// Regex + filter style validation helpers (CEP: regular expressions).
const CNIC_REGEX = /^\d{5}-\d{7}-\d$/;
const MOBILE_REGEX = /^03\d{2}-\d{7}$/;
const LANDLINE_REGEX = /^0\d{2,3}-\d{6,8}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LICENCE_REGEX = /^[A-Za-z0-9\-\/]{4,30}$/;

const isString = (value) => typeof value === "string";

const isNonEmptyString = (value, max = 255) =>
  isString(value) && value.trim().length > 0 && value.trim().length <= max;

const isValidEmail = (email) =>
  isString(email) && email.length <= 254 && EMAIL_REGEX.test(email.trim());

const isValidMobile = (phone) => isString(phone) && MOBILE_REGEX.test(phone.trim());

const isValidContactNumber = (phone) =>
  isString(phone) &&
  (MOBILE_REGEX.test(phone.trim()) || LANDLINE_REGEX.test(phone.trim()));

const isValidCnic = (cnic) => isString(cnic) && CNIC_REGEX.test(cnic.trim());

const isValidLicenceNo = (value) =>
  isString(value) && LICENCE_REGEX.test(value.trim());

// Minimum 8 characters with at least one letter and one digit.
const isStrongPassword = (password) =>
  isString(password) &&
  password.length >= 8 &&
  password.length <= 72 &&
  /[A-Za-z]/.test(password) &&
  /\d/.test(password);

// 0300-1234567 -> 03**-*****67
const maskPhone = (phone) => {
  if (!isString(phone) || phone.length < 6) return "****";
  return `${phone.slice(0, 2)}**-*****${phone.slice(-2)}`;
};

module.exports = {
  CNIC_REGEX,
  MOBILE_REGEX,
  isString,
  isNonEmptyString,
  isValidEmail,
  isValidMobile,
  isValidContactNumber,
  isValidCnic,
  isValidLicenceNo,
  isStrongPassword,
  maskPhone
};
