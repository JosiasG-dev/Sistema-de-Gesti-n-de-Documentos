import nodemailer from 'nodemailer';
import { config } from '../config/index.js';

let transporter;

function getTransporter() {
  if (!config.smtp.host) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      ...(config.smtp.user ? {
        auth: { user: config.smtp.user, pass: config.smtp.password }
      } : {})
    });
  }
  return transporter;
}

export class EmailService {
  static async send({ to, subject, text }) {
    if (!to) return false;
    if (!config.smtp.host) throw new Error('SMTP_HOST no está configurado; no se puede entregar el correo.');
    await getTransporter().sendMail({
      from: config.smtp.from,
      to,
      subject,
      text
    });
    return true;
  }

  static sendInBackground(message) {
    void this.send(message).catch(error => {
      console.error(`[Email] Delivery failed for ${message.to}:`, error);
    });
  }
}
