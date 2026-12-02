import crypto from "node:crypto";
import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import {
  clearSessionCookieOptions,
  getCurrentUser,
  hashPassword,
  readSupabaseDoc,
  sessionCookieOptions,
  signSessionToken,
  type StoredUser,
  verifyPassword,
  writeSupabaseDoc,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

const USERS_KEY = "negotiation_agent:users_v1";

function hashCode(code: string): string {
  return crypto.createHash("sha256").update(code.trim()).digest("hex");
}

async function sendResetCodeEmail(to: string, code: string): Promise<void> {
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
  if (!gmailUser || !gmailPass) {
    throw new Error("Email sending is not configured on the server.");
  }

  const senderName = process.env.SENDER_NAME?.trim() || "eve";
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: gmailUser, pass: gmailPass },
  });

  await transporter.sendMail({
    from: `"${senderName.replace(/"/g, "")}" <${gmailUser}>`,
    to,
    subject: "eve — Your Password Reset Code",
    text: `Your eve password reset code is: ${code}\n\nThis code expires in 15 minutes. If you did not request this, you can safely ignore this email.`,
  });
}

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json({ user });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      action?: "login" | "register" | "logout" | "forgot" | "reset";
      email?: string;
      password?: string;
      code?: string;
      newPassword?: string;
    };

    if (body.action === "logout") {
      const res = NextResponse.json({ ok: true, user: null });
      res.cookies.set(clearSessionCookieOptions());
      return res;
    }

    const email = body.email?.trim().toLowerCase() ?? "";
    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }

    const doc = await readSupabaseDoc<{ users?: StoredUser[] }>(USERS_KEY);
    const users = Array.isArray(doc?.users) ? doc.users : [];
    const existing = users.find((u) => u.email === email);

    if (body.action === "forgot") {
      if (!existing) {
        return NextResponse.json(
          { error: "No account found for this email. Please create an account first." },
          { status: 404 },
        );
      }

      const code = String(crypto.randomInt(100000, 999999));
      const updatedUsers = users.map((u) =>
        u.email === email
          ? {
              ...u,
              resetCodeHash: hashCode(code),
              resetExpiresAt: Date.now() + 15 * 60 * 1000,
            }
          : u,
      );
      await writeSupabaseDoc(USERS_KEY, { users: updatedUsers });
      await sendResetCodeEmail(email, code);

      return NextResponse.json({
        ok: true,
        message: "A 6-digit reset code has been sent to your email.",
      });
    }

    if (body.action === "reset") {
      const code = body.code?.trim() ?? "";
      const newPassword = body.newPassword ?? "";
      if (!code || code.length < 6) {
        return NextResponse.json({ error: "Please enter the 6-digit reset code." }, { status: 400 });
      }
      if (newPassword.length < 6) {
        return NextResponse.json(
          { error: "New password must be at least 6 characters." },
          { status: 400 },
        );
      }
      if (
        !existing ||
        !existing.resetCodeHash ||
        !existing.resetExpiresAt ||
        existing.resetExpiresAt < Date.now() ||
        existing.resetCodeHash !== hashCode(code)
      ) {
        return NextResponse.json(
          { error: "Invalid or expired reset code." },
          { status: 400 },
        );
      }

      const updatedUsers = users.map((u) =>
        u.email === email
          ? {
              email: u.email,
              passwordHash: hashPassword(newPassword),
              createdAt: u.createdAt,
            }
          : u,
      );
      await writeSupabaseDoc(USERS_KEY, { users: updatedUsers });

      const token = signSessionToken(email);
      const res = NextResponse.json({ ok: true, user: { email } });
      res.cookies.set(sessionCookieOptions(token));
      return res;
    }

    const password = body.password ?? "";
    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters." },
        { status: 400 },
      );
    }

    if (body.action === "register") {
      if (existing) {
        return NextResponse.json(
          { error: "An account with this email already exists. Please sign in." },
          { status: 409 },
        );
      }
      const created: StoredUser = {
        email,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      };
      await writeSupabaseDoc(USERS_KEY, { users: [...users, created] });
    } else {
      if (!existing || !verifyPassword(password, existing.passwordHash)) {
        return NextResponse.json(
          { error: "Invalid email or password." },
          { status: 401 },
        );
      }
    }

    const token = signSessionToken(email);
    const res = NextResponse.json({ ok: true, user: { email } });
    res.cookies.set(sessionCookieOptions(token));
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication failed" },
      { status: 500 },
    );
  }
}
