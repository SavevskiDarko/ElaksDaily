// The key the widget app is signed with, made from WIDGET_KEY: the same letters always make the same key,
// so there is no key file to keep or to lose. Writes it where sign.sh asks, and says if it does not belong
// to the certificate the app has carried until now.
//   WIDGET_KEY=… node key.mjs <folder for the key> <cert.pem, if there is one>
import { createECDH, createPrivateKey, createPublicKey, scryptSync, X509Certificate } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [folder, cert] = process.argv.slice(2), secret = (process.env.WIDGET_KEY || "").trim();
if (secret.length < 30 || new Set(secret).size < 12) {
  console.error("WIDGET_KEY has to be 30 or more random letters and numbers.");
  process.exit(1);
}
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;      // the order of P-256
const long = scryptSync(secret, "mk.centrala.widget", 48, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 });
const d = Buffer.from((BigInt("0x" + long.toString("hex")) % (N - 1n) + 1n).toString(16).padStart(64, "0"), "hex");
const e = createECDH("prime256v1");
e.setPrivateKey(d);
const p = e.getPublicKey(), b64 = (b) => b.toString("base64url");
const key = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: b64(d), x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)) } });
writeFileSync(folder + "/key.pem", key.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
writeFileSync(folder + "/key.pk8", key.export({ format: "der", type: "pkcs8" }), { mode: 0o600 });

if (cert && existsSync(cert)) {
  const mine = createPublicKey(key).export({ format: "der", type: "spki" }), its = new X509Certificate(readFileSync(cert)).publicKey.export({ format: "der", type: "spki" });
  if (!mine.equals(its)) {
    console.error("WIDGET_KEY is not the one the widget app was signed with before. Put the old one back: with another one, phones refuse the new version until the widget app is removed and installed again.");
    process.exit(1);
  }
}
