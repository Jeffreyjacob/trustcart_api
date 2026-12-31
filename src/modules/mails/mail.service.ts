import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import {
  buyerOrderConfirmedEmail,
  BuyerOrderInput,
  buyerOrderShippedEmail,
  buyerRefundProcessedEmail,
  EmailContent,
  passwordResetEmail,
  SellerOrderInput,
  sellerOrderReceivedEmail,
  sellerOrderRefundedEmail,
  storeCreatedEmail,
  verificationEmail,
} from './templates/email-templates.js';
import { MailPayloadMap, MailType, OrderEmailItem } from './mail.type.js';

@Injectable()
export class MailService {
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly frontendUrl: string;

  constructor(config: ConfigService) {
    const user = config.get<string>('SMTP_USER');
    const pass = config.get<string>('SMTP_PASSWORD');

    this.transporter = nodemailer.createTransport({
      host: config.getOrThrow<string>('SMTP_HOST'),
      port: config.getOrThrow<number>('SMTP_PORT'),
      secure: false,
      auth: user && pass ? { user, pass } : undefined,
    });
    this.from = config.getOrThrow<string>('MAIL_FROM');
    this.frontendUrl = config.getOrThrow<string>('FRONTEND_URL');
  }

  async sendVerificationEmail(to: string, token: string) {
    const link = `${this.frontendUrl}/verify-email?token=${encodeURIComponent(token)}`;
    await this.send(to, verificationEmail(link));
  }

  async sendPasswordResetEmail(to: string, token: string) {
    const link = `${this.frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await this.send(to, passwordResetEmail(link));
  }

  async sendBuyerOrderConfirmedEmail(to: string, input: BuyerOrderInput) {
    await this.send(
      to,
      buyerOrderConfirmedEmail({
        ...input,
      }),
    );
  }

  async sendsellerOrderReceivedEmail(to: string, input: SellerOrderInput) {
    await this.send(
      to,
      sellerOrderReceivedEmail({
        ...input,
      }),
    );
  }

  async sendBuyerRefundProcessed(
    p: MailPayloadMap[MailType.BuyerRefundProcessed],
  ) {
    const { to, ...rest } = p;
    await this.send(to, buyerRefundProcessedEmail(rest));
  }

  async sendSellerOrderRefund(p: MailPayloadMap[MailType.SellerOrderRefunded]) {
    const { to, ...rest } = p;
    await this.send(to, sellerOrderRefundedEmail(rest));
  }

  async sendBuyerOrderShipped(p: MailPayloadMap[MailType.BuyerOrderShipped]) {
    const { to, ...rest } = p;
    await this.send(to, buyerOrderShippedEmail(rest));
  }

  async sendCreateStoreEmail(
    to: string,
    storeName: string,
    name: string,
    slug: string,
  ) {
    const storeUrl = `${this.frontendUrl}/${encodeURIComponent(slug)}`;
    await this.send(
      to,
      storeCreatedEmail({
        sellerName: name,
        storeUrl,
        dashboardUrl: `${this.frontendUrl}/dashboard`,
        storeName,
      }),
    );
  }

  private async send(to: string, mail: EmailContent) {
    await this.transporter.sendMail({ from: this.from, to, ...mail });
  }
}
