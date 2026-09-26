const crypto = require("crypto");
const bcrypt = require("bcryptjs");

/**
 * Password and username handling for read-only form viewers.
 *
 * Viewers authenticate with a username/password the form owner sets, with no
 * email, no verification and no Firebase account. Passwords are stored only as
 * bcrypt hashes.
 */

const BCRYPT_ROUNDS = 12;

/**
 * Hash of a throwaway string, compared against when the supplied username does
 * not exist. Without it, "no such username" returns noticeably faster than
 * "wrong password", which is enough for an attacker to enumerate valid
 * usernames. Comparing against this constant makes both paths cost a full
 * bcrypt round.
 *
 * Regenerate with:
 *   node -e "console.log(require('bcryptjs').hashSync('inform-dummy-timing-guard', 12))"
 */
const DUMMY_HASH = "$2b$12$o70QjKSylAqcU8koBdg8te6qYnAMPHUZDu1kfHdAx/eBALbOdr4IO";

// Deliberately excludes 0/O/1/l/I so generated passwords survive being read
// aloud or retyped from an email.
const CHARSET_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const CHARSET_LOWER = "abcdefghijkmnopqrstuvwxyz";
const CHARSET_DIGITS = "23456789";
const CHARSET_SYMBOLS = "!@#$%^&*-_=+";
const CHARSET_ALL =
  CHARSET_UPPER + CHARSET_LOWER + CHARSET_DIGITS + CHARSET_SYMBOLS;

const GENERATED_PASSWORD_LENGTH = 20;
const MIN_PASSWORD_LENGTH = 8;
const RECOMMENDED_PASSWORD_LENGTH = 12;

// Usernames double as Firestore document IDs, hence the conservative charset.
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "1234567890",
  "123456",
  "qwertyui",
  "qwerty123",
  "letmein1",
  "welcome1",
  "welcome123",
  "admin123",
  "administrator",
  "iloveyou1",
  "sunshine1",
  "princess1",
  "football1",
  "baseball1",
  "superman1",
  "inform123",
  "informbythub",
]);

/**
 * Usernames are matched case-insensitively so "Viewer" and "viewer" cannot end
 * up as two separate credentials for the same person.
 */
function normalizeUsername(username) {
  return String(username).trim().toLowerCase();
}

function isValidUsername(username) {
  return USERNAME_PATTERN.test(username);
}

function passwordComplexity(password) {
  let classes = 0;
  if (/[a-z]/.test(password)) classes += 1;
  if (/[A-Z]/.test(password)) classes += 1;
  if (/[0-9]/.test(password)) classes += 1;
  if (/[^a-zA-Z0-9]/.test(password)) classes += 1;
  return classes;
}

/**
 * Judges a password the owner typed in themselves. The generated default is
 * always strong, so this only governs the override path.
 *
 * @param {string} password
 * @param {{username?: string, formName?: string}} [context]
 * @returns {{acceptable: boolean, warnings: string[]}} `acceptable: false` means
 *   reject outright; a truthy result with warnings means allow but warn.
 */
function assessPassword(password, context = {}) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return {
      acceptable: false,
      warnings: [`Use at least ${MIN_PASSWORD_LENGTH} characters.`],
    };
  }

  const lower = password.toLowerCase();

  if (COMMON_PASSWORDS.has(lower)) {
    return {
      acceptable: false,
      warnings: ["That password is too common. Pick something less guessable."],
    };
  }

  const warnings = [];

  if (password.length < RECOMMENDED_PASSWORD_LENGTH) {
    warnings.push(
      `Shorter than ${RECOMMENDED_PASSWORD_LENGTH} characters, so easier to guess.`
    );
  }

  if (passwordComplexity(password) < 3) {
    warnings.push(
      "Uses only one or two character types. Mix upper case, lower case, numbers and symbols."
    );
  }

  if (/(.)\1{2,}/.test(password)) {
    warnings.push("Contains repeated characters.");
  }

  if (context.username && lower.includes(normalizeUsername(context.username))) {
    warnings.push("Contains the username.");
  }

  if (
    context.formName &&
    String(context.formName).length >= 4 &&
    lower.includes(String(context.formName).toLowerCase().replace(/\s+/g, ""))
  ) {
    warnings.push("Contains the form name.");
  }

  return { acceptable: true, warnings };
}

function randomFrom(charset) {
  return charset[crypto.randomInt(0, charset.length)];
}

/**
 * Cryptographically random password with at least one character from each
 * class, then shuffled with a crypto-seeded Fisher-Yates so the guaranteed
 * characters are not always in the same positions.
 */
function generatePassword(length = GENERATED_PASSWORD_LENGTH) {
  const size = Math.max(length, MIN_PASSWORD_LENGTH);
  const chars = [
    randomFrom(CHARSET_UPPER),
    randomFrom(CHARSET_LOWER),
    randomFrom(CHARSET_DIGITS),
    randomFrom(CHARSET_SYMBOLS),
  ];

  while (chars.length < size) {
    chars.push(randomFrom(CHARSET_ALL));
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join("");
}

async function hashPassword(plaintext) {
  return bcrypt.hash(plaintext, BCRYPT_ROUNDS);
}

async function verifyPassword(plaintext, hash) {
  if (typeof hash !== "string" || hash.length === 0) {
    return false;
  }
  try {
    return await bcrypt.compare(plaintext, hash);
  } catch {
    return false;
  }
}

module.exports = {
  BCRYPT_ROUNDS,
  DUMMY_HASH,
  normalizeUsername,
  isValidUsername,
  assessPassword,
  generatePassword,
  hashPassword,
  verifyPassword,
};
