const calculateAge = (dateOfBirth, currentDate = new Date()) => {
  if (!dateOfBirth) {
    return null;
  }

  const dob = new Date(dateOfBirth);

  if (Number.isNaN(dob.getTime())) {
    return null;
  }

  let age = currentDate.getFullYear() - dob.getFullYear();

  const monthDifference =
    currentDate.getMonth() - dob.getMonth();

  if (
    monthDifference < 0 ||
    (
      monthDifference === 0 &&
      currentDate.getDate() < dob.getDate()
    )
  ) {
    age--;
  }

  return age;
};

const getEligibleAgainDate = (
  lastDonationDate,
  cooldownDays = 90
) => {
  if (!lastDonationDate) {
    return null;
  }

  const eligibleDate = new Date(lastDonationDate);

  if (Number.isNaN(eligibleDate.getTime())) {
    return null;
  }

  eligibleDate.setDate(
    eligibleDate.getDate() + cooldownDays
  );

  return eligibleDate;
};

const checkDonorEligibility = ({
  donor,
  user,
  cooldownDays = 90,
  currentDate = new Date()
}) => {
  const reasons = [];

  if (!donor) {
    return {
      eligible: false,
      reasons: ["Donor profile not found"]
    };
  }

  if (!user) {
    return {
      eligible: false,
      reasons: ["Donor account not found"]
    };
  }

  const age = calculateAge(
    donor.dateOfBirth,
    currentDate
  );

  if (age === null || age < 18 || age > 60) {
    reasons.push("Donor age must be between 18 and 60 years");
  }

  if (
    typeof donor.weight !== "number" ||
    donor.weight < 50
  ) {
    reasons.push("Donor weight must be at least 50 kg");
  }

  if (donor.availability !== true) {
    reasons.push("Donor availability is turned off");
  }

  if (user.status !== "active") {
    reasons.push("Donor account is not active");
  }

  if (donor.lastDonationDate) {
    const eligibleAgainDate = getEligibleAgainDate(
      donor.lastDonationDate,
      cooldownDays
    );

    if (
      !eligibleAgainDate ||
      eligibleAgainDate > currentDate
    ) {
      reasons.push("Donation cooldown period has not completed");
    }
  }

  return {
    eligible: reasons.length === 0,
    age,
    eligibleAgainDate: getEligibleAgainDate(
      donor.lastDonationDate,
      cooldownDays
    ),
    reasons
  };
};

module.exports = {
  calculateAge,
  getEligibleAgainDate,
  checkDonorEligibility
};