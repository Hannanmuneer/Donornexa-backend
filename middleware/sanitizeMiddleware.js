// Blocks NoSQL operator injection ({"email": {"$gt": ""}}).
// Written by hand because express-mongo-sanitize is not compatible with
// Express 5 (req.query became a read-only getter).
const clean = (value) => {
  if (Array.isArray(value)) {
    value.forEach(clean);
  } else if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      if (key.startsWith("$") || key.includes(".")) {
        delete value[key];
      } else {
        clean(value[key]);
      }
    }
  }
};

const sanitizeInput = (req, res, next) => {
  clean(req.body);
  clean(req.params);
  next();
};

module.exports = sanitizeInput;
