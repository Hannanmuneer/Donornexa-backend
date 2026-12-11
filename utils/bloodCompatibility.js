// Red Blood Cell (RBC) compatibility reference map.
// This is a software-level reference only.
// Final donor suitability and compatibility must be verified
// by qualified blood-bank staff.

const BLOOD_GROUPS = [
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-"
];

// Key = donor blood group
// Value = recipient blood groups supported by this reference map.
const RBC_DONOR_COMPATIBILITY = Object.freeze({
  "O-": Object.freeze([
    "O-",
    "O+",
    "A-",
    "A+",
    "B-",
    "B+",
    "AB-",
    "AB+"
  ]),

  "O+": Object.freeze([
    "O+",
    "A+",
    "B+",
    "AB+"
  ]),

  "A-": Object.freeze([
    "A-",
    "A+",
    "AB-",
    "AB+"
  ]),

  "A+": Object.freeze([
    "A+",
    "AB+"
  ]),

  "B-": Object.freeze([
    "B-",
    "B+",
    "AB-",
    "AB+"
  ]),

  "B+": Object.freeze([
    "B+",
    "AB+"
  ]),

  "AB-": Object.freeze([
    "AB-",
    "AB+"
  ]),

  "AB+": Object.freeze([
    "AB+"
  ])
});

// Check whether a donor group is compatible with a recipient group
// according to this RBC reference map.
const isCompatibleDonorForRecipient = (
  donorBloodGroup,
  recipientBloodGroup
) => {
  if (
    !BLOOD_GROUPS.includes(donorBloodGroup) ||
    !BLOOD_GROUPS.includes(recipientBloodGroup)
  ) {
    return false;
  }

  return RBC_DONOR_COMPATIBILITY[
    donorBloodGroup
  ].includes(recipientBloodGroup);
};

// Get all donor groups listed as compatible with a recipient group.
const getCompatibleDonorGroups = (
  recipientBloodGroup
) => {
  if (!BLOOD_GROUPS.includes(recipientBloodGroup)) {
    return [];
  }

  return BLOOD_GROUPS.filter(donorBloodGroup =>
    isCompatibleDonorForRecipient(
      donorBloodGroup,
      recipientBloodGroup
    )
  );
};

// Get all recipient groups listed for a donor group.
const getCompatibleRecipientGroups = (
  donorBloodGroup
) => {
  if (!BLOOD_GROUPS.includes(donorBloodGroup)) {
    return [];
  }

  return [
    ...RBC_DONOR_COMPATIBILITY[donorBloodGroup]
  ];
};

module.exports = {
  BLOOD_GROUPS,
  RBC_DONOR_COMPATIBILITY,
  isCompatibleDonorForRecipient,
  getCompatibleDonorGroups,
  getCompatibleRecipientGroups
};