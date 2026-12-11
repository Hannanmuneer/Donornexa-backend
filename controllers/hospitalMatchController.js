// Hospital side of matching: ranked donor list (masked phone), contact reveal
// after acceptance (audited), and live eligible-donor search.
const mongoose = require("mongoose");

const RequestMatch = require("../models/RequestMatch");
const BloodRequest = require("../models/BloodRequest");
const Hospital = require("../models/Hospital");
const Donor = require("../models/Donor");
const User = require("../models/User");
const Settings = require("../models/Settings");

const createAuditLog = require("../utils/auditLogHelper");
const { maskPhone } = require("../utils/validators");
const { checkDonorEligibility } = require("../utils/donorEligibility");
const {
  BLOOD_GROUPS,
  getCompatibleDonorGroups
} = require("../utils/bloodCompatibility");

const getCooldownDays = async () => {
  const setting = await Settings.findOne({ key: "donationCooldownDays" }).lean();
  const value = Number(setting?.value ?? 90);
  return Number.isInteger(value) && value >= 1 && value <= 365 ? value : 90;
};

const getOwnHospital = async (userId) => Hospital.findOne({ userId });

// GET /api/request-matches/request/:requestId
// Ranked list of matched donors. Phone is masked, name is hidden.
const getRequestMatches = async (req, res) => {
  try {
    const { requestId } = req.params;

    if (!mongoose.isValidObjectId(requestId)) {
      return res.status(400).json({ success: false, message: "Invalid blood request ID" });
    }

    const hospital = await getOwnHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({ success: false, message: "Hospital profile not found" });
    }

    const bloodRequest = await BloodRequest.findOne({
      _id: requestId,
      hospitalId: hospital._id
    }).lean();

    if (!bloodRequest) {
      return res.status(404).json({ success: false, message: "Blood request not found" });
    }

    const matches = await RequestMatch.find({ requestId })
      .populate({
        path: "donorId",
        select: "bloodGroup phone city lastDonationDate",
        populate: { path: "city", select: "name" }
      })
      .sort({ rank: 1 })
      .lean();

    const ranked = matches.map((match) => ({
      matchId: match._id,
      rank: match.rank,
      matchScore: match.matchScore,
      rankingBreakdown: match.rankingBreakdown,
      status: match.status,
      respondedAt: match.respondedAt,
      donor: {
        bloodGroup: match.donorId?.bloodGroup,
        city: match.donorId?.city?.name,
        maskedPhone: maskPhone(match.donorId?.phone),
        // Real contact only via the audited reveal endpoint
        contactAvailable: ["accepted", "donated"].includes(match.status)
      }
    }));

    return res.status(200).json({
      success: true,
      count: ranked.length,
      request: {
        _id: bloodRequest._id,
        bloodGroup: bloodRequest.bloodGroup,
        unitsNeeded: bloodRequest.unitsNeeded,
        unitsAccepted: bloodRequest.unitsAccepted,
        unitsFulfilled: bloodRequest.unitsFulfilled,
        status: bloodRequest.status
      },
      matches: ranked
    });
  } catch (error) {
    console.error("Get Request Matches Error:", error);
    return res.status(500).json({ success: false, message: "Unable to fetch matched donors" });
  }
};

// GET /api/request-matches/:matchId/contact
// Donor contact is revealed only after the donor accepts. Every reveal is audited.
const revealDonorContact = async (req, res) => {
  try {
    const { matchId } = req.params;

    if (!mongoose.isValidObjectId(matchId)) {
      return res.status(400).json({ success: false, message: "Invalid match ID" });
    }

    const hospital = await getOwnHospital(req.user._id);

    if (!hospital) {
      return res.status(404).json({ success: false, message: "Hospital profile not found" });
    }

    const match = await RequestMatch.findById(matchId).populate({
      path: "donorId",
      select: "phone userId"
    });

    if (!match) {
      return res.status(404).json({ success: false, message: "Match not found" });
    }

    const bloodRequest = await BloodRequest.findOne({
      _id: match.requestId,
      hospitalId: hospital._id
    }).select("_id");

    if (!bloodRequest) {
      return res.status(404).json({ success: false, message: "Match not found" });
    }

    if (!["accepted", "donated"].includes(match.status)) {
      return res.status(403).json({
        success: false,
        message: "Donor contact is available only after the donor accepts"
      });
    }

    const donorUser = await User.findById(match.donorId.userId).select("name");

    if (!match.contactRevealedAt) {
      match.contactRevealedAt = new Date();
      await match.save();
    }

    await createAuditLog({
      userId: req.user._id,
      action: "DONOR_CONTACT_REVEALED",
      entityType: "RequestMatch",
      entityId: match._id,
      oldValue: null,
      newValue: {
        requestId: String(match.requestId),
        donorId: String(match.donorId._id)
      },
      ipAddress: req.ip || ""
    });

    return res.status(200).json({
      success: true,
      contact: {
        matchId: match._id,
        name: donorUser?.name,
        phone: match.donorId.phone
      }
    });
  } catch (error) {
    console.error("Reveal Donor Contact Error:", error);
    return res.status(500).json({ success: false, message: "Unable to reveal donor contact" });
  }
};

// GET /api/hospitals/donors/search?bloodGroup=A+&cityId=...&page=1&limit=10
// Anonymised, eligible donors only (no name, no phone). Used with a debounced search box.
const searchEligibleDonors = async (req, res) => {
  try {
    const hospital = await getOwnHospital(req.user._id);

    if (!hospital || hospital.verificationStatus !== "approved") {
      return res.status(403).json({
        success: false,
        message: "Only approved hospitals can search donors"
      });
    }

    const { bloodGroup, cityId } = req.query;

    if (typeof bloodGroup !== "string" || !BLOOD_GROUPS.includes(bloodGroup)) {
      return res.status(400).json({ success: false, message: "A valid blood group is required" });
    }

    if (cityId !== undefined && !mongoose.isValidObjectId(cityId)) {
      return res.status(400).json({ success: false, message: "Invalid city" });
    }

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);
    const cooldownDays = await getCooldownDays();

    const donors = await Donor.find({
      bloodGroup: { $in: getCompatibleDonorGroups(bloodGroup) },
      city: cityId || hospital.city,
      availability: true
    })
      .populate("city", "name")
      .lean();

    const users = await User.find({
      _id: { $in: donors.map((d) => d.userId) },
      status: "active"
    })
      .select("_id status")
      .lean();

    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const eligible = donors
      .filter((donor) =>
        checkDonorEligibility({
          donor,
          user: userMap.get(String(donor.userId)),
          cooldownDays
        }).eligible
      )
      .sort(
        (a, b) =>
          (a.lastDonationDate ? new Date(a.lastDonationDate) : 0) -
          (b.lastDonationDate ? new Date(b.lastDonationDate) : 0)
      );

    const total = eligible.length;
    const items = eligible.slice((page - 1) * limit, page * limit).map((donor) => ({
      donorId: donor._id,
      bloodGroup: donor.bloodGroup,
      city: donor.city?.name,
      lastDonationDate: donor.lastDonationDate
    }));

    return res.status(200).json({
      success: true,
      count: items.length,
      totalDonors: total,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      donors: items
    });
  } catch (error) {
    console.error("Search Eligible Donors Error:", error);
    return res.status(500).json({ success: false, message: "Unable to search donors" });
  }
};

module.exports = { getRequestMatches, revealDonorContact, searchEligibleDonors };
