import { escapeHtml, introText, wrap } from "@/lib/emailShell";

export function passwordResetEmail(who: string, tempPassword: string): { subject: string; html: string } {
  const passwordBlock = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
      <tr>
        <td style="padding:14px 18px; background:#f9fafb; border:1px solid #eef0f2; border-radius:8px; text-align:center;">
          <span style="font-family:ui-monospace,Consolas,monospace; font-size:18px; font-weight:700; letter-spacing:1px; color:#111827;">${escapeHtml(
            tempPassword
          )}</span>
        </td>
      </tr>
    </table>`;

  return {
    subject: "Your password has been reset",
    html: wrap(
      "Your password has been reset — here's your new temporary one",
      "Password reset",
      introText(`${who} (a Super Admin) reset your password. Your new temporary password is:`) +
        passwordBlock +
        introText("Sign in with it — you'll be asked to choose your own password straight away, before you can use anything else.")
    ),
  };
}

// The one-time code that unlocks a Super Admin account locked by wrong
// passwords (0.5.39, lib/loginUnlock.ts).
export function loginUnlockEmail(code: string, minutes: number): { subject: string; html: string } {
  const codeBlock = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
      <tr>
        <td style="padding:14px 18px; background:#f9fafb; border:1px solid #eef0f2; border-radius:8px; text-align:center;">
          <span style="font-family:ui-monospace,Consolas,monospace; font-size:22px; font-weight:700; letter-spacing:4px; color:#111827;">${escapeHtml(
            code
          )}</span>
        </td>
      </tr>
    </table>`;
  return {
    subject: "Your account unlock code",
    html: wrap(
      "Your account unlock code",
      "Account locked",
      introText("Your account was locked after too many wrong passwords. To unlock it, enter this code on the sign-in page:") +
        codeBlock +
        introText(
          `The code works once, for ${minutes} minutes. If you didn't ask for it, someone may be guessing your password: you can still sign in, and consider changing your password.`
        )
    ),
  };
}
