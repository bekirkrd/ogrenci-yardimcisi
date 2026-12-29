import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface OutgoingEmail {
  messageId?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export class EmailDeliveryError extends Error {
  constructor(readonly code: string) {
    super('Email delivery failed');
    this.name = 'EmailDeliveryError';
  }
}

@Injectable()
export class AuthMailerService {
  private transporter: Transporter | null = null;

  async verifyConnection(): Promise<void> {
    try {
      await this.getTransporter().verify();
    } catch {
      throw new EmailDeliveryError('SMTP_CONNECTION_FAILED');
    }
  }

  async send(message: OutgoingEmail): Promise<void> {
    const transporter = this.getTransporter();
    const from = process.env.SMTP_FROM;

    if (!from) {
      throw new EmailDeliveryError('SMTP_NOT_CONFIGURED');
    }

    try {
      await transporter.sendMail({ ...message, from });
    } catch (error) {
      if (
        message.messageId &&
        error instanceof Error &&
        !('responseCode' in error) &&
        !(
          'command' in error &&
          ['CONN', 'AUTH', 'EHLO', 'MAIL FROM', 'RCPT TO'].includes(
            String(error.command),
          )
        )
      ) {
        throw new EmailDeliveryError('SMTP_OUTCOME_UNKNOWN');
      }
      throw new EmailDeliveryError('SMTP_DELIVERY_FAILED');
    }
  }

  private getTransporter(): Transporter {
    if (this.transporter) {
      return this.transporter;
    }

    const host = process.env.SMTP_HOST;
    const portValue = process.env.SMTP_PORT ?? '587';
    const port = Number(portValue);
    const secure = process.env.SMTP_SECURE === 'true';
    const user = process.env.SMTP_USER;
    const password = process.env.SMTP_PASSWORD;

    if (
      !host ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65_535 ||
      Boolean(user) !== Boolean(password)
    ) {
      throw new EmailDeliveryError('SMTP_NOT_CONFIGURED');
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
      requireTLS: process.env.NODE_ENV === 'production' && !secure,
      ...(user && password ? { auth: { user, pass: password } } : {}),
    });

    return this.transporter;
  }
}
