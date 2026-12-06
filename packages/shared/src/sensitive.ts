const blockedWords = new Set(["password", "passwd", "pwd", "pass", "passcode", "cvv", "cvc", "csc", "ssn", "aadhaar", "aadhar", "otp", "secret", "token", "pin", "iban", "ccnum", "cc", "card", "creditcard", "debitcard", "cardnumber", "cardno"]);

export function isSensitiveName(name: string): boolean {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.some((word) => blockedWords.has(word))) return true;
  const squashed = name.toLowerCase().replace(/[^a-z]/g, "");
  return /(credit|debit)card|cardnumber|cardno|accountnumber|apikey/.test(squashed);
}
