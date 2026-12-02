import nodemailer from "nodemailer";

export interface SendEmailResult {
  id?: string;
  simulated: boolean;
  provider?: "gmail" | "resend";
  from?: string;
  note?: string;
}

/**
 * Send an email using Gmail SMTP (`GMAIL_USER` + `GMAIL_APP_PASSWORD`) if configured,
 * falling back to Resend (`RESEND_API_KEY` + `RESEND_FROM_EMAIL`), or returning simulated mode.
 */
export async function sendEmail(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<SendEmailResult> {
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");

  if (gmailUser && gmailPass) {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: gmailUser,
        pass: gmailPass,
      },
    });

    const senderName = process.env.SENDER_NAME?.trim() || "eve";
    const formattedFrom = `"${senderName.replace(/"/g, "")}" <${gmailUser}>`;

    const info = await transporter.sendMail({
      from: formattedFrom,
      to: params.to,
      subject: params.subject,
      text: params.text,
    });

    return {
      id: info.messageId,
      simulated: false,
      provider: "gmail",
      from: formattedFrom,
    };
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (apiKey && from) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Resend API error (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as { id?: string };
    return {
      id: data.id,
      simulated: false,
      provider: "resend",
      from,
    };
  }

  return {
    simulated: true,
    note: "No email provider configured (set GMAIL_USER + GMAIL_APP_PASSWORD, or RESEND_API_KEY + RESEND_FROM_EMAIL); logged simulated email.",
  };
}
