const BRAND = {
  primary: '#F59E0B', // amber: button and logo mark
  primaryText: '#1F2937', // dark text that sits on the amber
  accent: '#C2410C', // deep orange: links
  accentDark: '#7C2D12', // dark brown-orange: wordmark and headings
  ink: '#1F2937',
  muted: '#6B7280',
  pageBg: '#FFF8EB', // warm cream
  card: '#FFFFFF',
  border: '#F3E3C3',
};

const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;

const P = `margin:0 0 12px;font-size:15px;line-height:1.6;color:${BRAND.ink};`;

function logo(): string {
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
    <tr>
      <td style="background:${BRAND.primary};width:36px;height:36px;border-radius:8px;text-align:center;vertical-align:middle;font-family:${FONT};font-size:20px;font-weight:700;color:${BRAND.primaryText};line-height:36px;">T</td>
      <td style="padding-left:10px;font-family:${FONT};font-size:22px;font-weight:700;color:${BRAND.accentDark};letter-spacing:-0.3px;">Trustcart</td>
    </tr>
  </table>`;
}

function button(label: string, href: string): string {
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px auto;">
    <tr>
      <td align="center" style="background:${BRAND.primary};border-radius:8px;">
        <a href="${href}" target="_blank"
           style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:16px;font-weight:700;color:${BRAND.primaryText};text-decoration:none;border-radius:8px;">
          ${label}
        </a>
      </td>
    </tr>
  </table>`;
}

type LayoutInput = {
  preheader: string;
  title: string;
  bodyHtml: string;
  buttonLabel?: string;
  link?: string;
  footerNote: string;
};

export function layout(i: LayoutInput): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${i.title}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.pageBg};">
  <!-- Preheader: the preview text shown in the inbox list -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${i.preheader}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.pageBg};">
    <tr>
      <td align="center" style="padding:32px 16px;">

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
          <tr><td style="padding-bottom:24px;">${logo()}</td></tr>

          <tr>
            <td style="background:${BRAND.card};border:1px solid ${BRAND.border};border-radius:12px;padding:36px 32px;font-family:${FONT};color:${BRAND.ink};">
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${BRAND.accentDark};">${i.title}</h1>
               ${i.bodyHtml}
               ${
                 i.buttonLabel && i.link
                   ? `${button(i.buttonLabel, i.link)}
       <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:${BRAND.muted};">If the button doesn't work, copy this link into your browser:</p>
       <p style="margin:0;font-size:13px;line-height:1.5;word-break:break-all;"><a href="${i.link}" style="color:${BRAND.accent};">${i.link}</a></p>`
                   : ''
               }
</td>
          </tr>

          <tr>
            <td align="center" style="padding:20px 8px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${BRAND.muted};">
              ${i.footerNote}<br>
              &copy; ${new Date().getFullYear()} Trustcart. Safe payments for online sellers and buyers.
            </td>
          </tr>
        </table>

      </td>
    </tr>
  </table>
</body>
</html>`;
}

export type EmailContent = { subject: string; html: string; text: string };

export function verificationEmail(link: string): EmailContent {
  return {
    subject: 'Verify your Trustcart email',
    html: layout({
      preheader: 'Confirm your email to start selling on Trustcart.',
      title: 'Confirm your email address',
      bodyHtml: `
        <p style="${P}">Welcome to Trustcart! Please confirm your email address to activate your account and set up your store.</p>
        <p style="${P}">This link expires in <strong>1 hour</strong>.</p>`,
      buttonLabel: 'Verify my email',
      link,
      footerNote:
        "You're receiving this because someone signed up with this email address. If that wasn't you, you can ignore this message.",
    }),
    text: `Welcome to Trustcart!\n\nConfirm your email address: ${link}\n\nThis link expires in 1 hour. If you didn't sign up, ignore this email.`,
  };
}

export function passwordResetEmail(link: string): EmailContent {
  return {
    subject: 'Reset your Trustcart password',
    html: layout({
      preheader: 'Use this link to choose a new password.',
      title: 'Reset your password',
      bodyHtml: `
        <p style="${P}">We received a request to reset the password for your Trustcart account.</p>
        <p style="${P}">This link expires in <strong>30 minutes</strong> and can only be used once. For your security, resetting your password signs you out of all devices.</p>`,
      buttonLabel: 'Choose a new password',
      link,
      footerNote:
        "Didn't ask for this? You can safely ignore this email and your password will stay the same.",
    }),
    text: `Reset your Trustcart password: ${link}\n\nThis link expires in 30 minutes and works once. If you didn't ask for this, ignore this email.`,
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type StoreCreatedInput = {
  sellerName: string;
  storeName: string;
  storeUrl: string;
  dashboardUrl: string;
};

export function storeCreatedEmail(input: StoreCreatedInput): EmailContent {
  const seller = escapeHtml(input.sellerName);
  const store = escapeHtml(input.storeName);
  const LI = `margin:0 0 8px;font-size:15px;line-height:1.6;color:${BRAND.ink};`;

  return {
    // Subjects are plain text, so no HTML escaping, but strip line breaks
    subject: `${input.storeName.replace(/[\r\n]+/g, ' ')} is ready on Trustcart`,
    html: layout({
      preheader: `Your store ${store} has been created. Here's what to do next.`,
      title: 'Your store is ready',
      bodyHtml: `
        <p style="${P}">Hi ${seller},</p>
        <p style="${P}">Your store <strong>${store}</strong> has been created on Trustcart. This is your store link:</p>
        <p style="${P}"><a href="${input.storeUrl}" style="color:${BRAND.accent};font-weight:600;word-break:break-all;">${input.storeUrl}</a></p>
        <p style="${P}">To start selling:</p>
        <ul style="margin:0 0 12px;padding-left:20px;">
          <li style="${LI}">Add your bank account so you can receive payouts</li>
          <li style="${LI}">Add your products with photos, prices and stock</li>
          <li style="${LI}">Publish them, then share your link with customers</li>
        </ul>`,
      buttonLabel: 'Go to my dashboard',
      link: input.dashboardUrl,
      footerNote:
        "You're receiving this because you created a store on Trustcart.",
    }),
    text: `Hi ${input.sellerName},\n\nYour store "${input.storeName}" has been created on Trustcart.\n\nYour store link: ${input.storeUrl}\n\nNext steps:\n- Add your bank account so you can receive payouts\n- Add your products with photos, prices and stock\n- Publish them, then share your link with customers\n\nDashboard: ${input.dashboardUrl}`,
  };
}

const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
});
const formatNaira = (kobo: number) => naira.format(kobo / 100);

type OrderEmailItem = {
  name: string;
  label: string;
  quantity: number;
  unitPriceKobo: number;
};

function itemsTable(items: OrderEmailItem[], totalKobo: number): string {
  const TD = `padding:10px 0;border-bottom:1px solid ${BRAND.border};font-family:${FONT};font-size:14px;line-height:1.5;color:${BRAND.ink};`;
  const rows = items
    .map(
      (i) => `
      <tr>
        <td style="${TD}">
          <strong>${escapeHtml(i.name)}</strong><br>
          <span style="color:${BRAND.muted};">${escapeHtml(i.label)} &times; ${i.quantity}</span>
        </td>
        <td align="right" style="${TD}white-space:nowrap;">${formatNaira(i.unitPriceKobo * i.quantity)}</td>
      </tr>`,
    )
    .join('');

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px;">
    ${rows}
    <tr>
      <td style="padding:12px 0 0;font-family:${FONT};font-size:15px;font-weight:700;color:${BRAND.accentDark};">Total</td>
      <td align="right" style="padding:12px 0 0;font-family:${FONT};font-size:15px;font-weight:700;color:${BRAND.accentDark};white-space:nowrap;">${formatNaira(totalKobo)}</td>
    </tr>
  </table>`;
}

const itemsText = (items: OrderEmailItem[]) =>
  items
    .map(
      (i) =>
        `- ${i.name} (${i.label}) x ${i.quantity}: ${formatNaira(i.unitPriceKobo * i.quantity)}`,
    )
    .join('\n');

export type BuyerOrderInput = {
  buyerName: string;
  storeName: string;
  orderRef: string;
  totalKobo: number;
  items: OrderEmailItem[];
  trackingUrl?: string; // add once the tracking link can be rebuilt
};

export function buyerOrderConfirmedEmail(input: BuyerOrderInput): EmailContent {
  const buyer = escapeHtml(input.buyerName);
  const store = escapeHtml(input.storeName);

  return {
    subject: `Order ${input.orderRef} confirmed: ${input.storeName.replace(/[\r\n]+/g, ' ')}`,
    html: layout({
      preheader: `We received your payment for order ${input.orderRef}.`,
      title: 'Your order is confirmed',
      bodyHtml: `
        <p style="${P}">Hi ${buyer},</p>
        <p style="${P}">We received your payment for your order from <strong>${store}</strong>. Your order reference is <strong>${input.orderRef}</strong>.</p>
        ${itemsTable(input.items, input.totalKobo)}
        <p style="${P}"><strong>What happens next</strong></p>
        <p style="${P}">The seller will pack and ship your order, and we'll email you when it's on its way. Your money is held safely by Trustcart and is only released to the seller after you confirm that you received your order.</p>`,
      buttonLabel: input.trackingUrl ? 'Track my order' : undefined,
      link: input.trackingUrl,
      footerNote:
        "You're receiving this because you placed an order on Trustcart.",
    }),
    text: `Hi ${input.buyerName},\n\nWe received your payment for your order from "${input.storeName}". Reference: ${input.orderRef}\n\n${itemsText(input.items)}\n\nTotal: ${formatNaira(input.totalKobo)}\n\nThe seller will ship your order and we'll email you. Your money is held safely by Trustcart until you confirm you received it.${input.trackingUrl ? `\n\nTrack your order: ${input.trackingUrl}` : ''}`,
  };
}

export type SellerOrderInput = {
  sellerName: string;
  storeName: string;
  orderRef: string;
  buyerName: string;
  totalKobo: number;
  items: OrderEmailItem[];
  orderUrl: string;
};

export function sellerOrderReceivedEmail(
  input: SellerOrderInput,
): EmailContent {
  const seller = escapeHtml(input.sellerName);
  const store = escapeHtml(input.storeName);
  const buyer = escapeHtml(input.buyerName);

  return {
    subject: `New paid order ${input.orderRef} on ${input.storeName.replace(/[\r\n]+/g, ' ')}`,
    html: layout({
      preheader: `${input.buyerName} paid for order ${input.orderRef}. Time to ship.`,
      title: 'You have a new paid order',
      bodyHtml: `
        <p style="${P}">Hi ${seller},</p>
        <p style="${P}"><strong>${buyer}</strong> has paid for order <strong>${input.orderRef}</strong> on <strong>${store}</strong>.</p>
        ${itemsTable(input.items, input.totalKobo)}
        <p style="${P}"><strong>What to do next</strong></p>
        <p style="${P}">Open the order to see the delivery details, then pack and ship it. After you mark it as shipped (add a note or a photo), the buyer is notified. The payment is held by Trustcart and is paid out to you after the buyer confirms delivery.</p>`,
      buttonLabel: 'View order',
      link: input.orderUrl,
      footerNote:
        "You're receiving this because you have a store on Trustcart.",
    }),
    text: `Hi ${input.sellerName},\n\n${input.buyerName} has paid for order ${input.orderRef} on "${input.storeName}".\n\n${itemsText(input.items)}\n\nTotal: ${formatNaira(input.totalKobo)}\n\nView the order and ship it: ${input.orderUrl}\n\nThe payment is held by Trustcart and paid out to you after the buyer confirms delivery.`,
  };
}
