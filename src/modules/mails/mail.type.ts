export enum MailType {
  VerifyEmail = 'verify-email',
  ResetPasswordEmail = 'reset-password',
  CreateStore = 'create-store',
  BuyerOrderConfirmed = 'buyer-order-confirmed',
  SellerOrderRecieved = 'seller-order-recieved',
  BuyerRefundProcessed = 'buyer-refund-processed',
  SellerOrderRefunded = 'seller-order-refunded',
  BuyerOrderShipped = 'buyer-order-shipped',
}

export type RefundReasonCode = 'LATE_PAYMENT_NO_STOCK' | 'PAID_AFTER_CANCEL';

export type MailJob = {
  outBoxId: string;
};

export type OrderEmailItem = {
  name: string;
  label: string;
  quantity: number;
  unitPriceKobo: number;
};

export type MailPayloadMap = {
  [MailType.VerifyEmail]: { to: string; token: string };
  [MailType.ResetPasswordEmail]: { to: string; token: string };
  [MailType.CreateStore]: {
    to: string;
    storeName: string;
    name: string;
    slug: string;
  };
  [MailType.BuyerOrderConfirmed]: {
    to: string;
    buyerName: string;
    storeName: string;
    orderRef: string;
    totalKobo: number;
    trackingUrl: string;
    items: OrderEmailItem[];
  };
  [MailType.SellerOrderRecieved]: {
    to: string;
    sellerName: string;
    storeName: string;
    orderRef: string;
    buyerName: string;
    totalKobo: number;
    items: OrderEmailItem[];
    orderUrl: string;
  };
  [MailType.BuyerRefundProcessed]: {
    to: string;
    buyerName: string;
    storeName: string;
    storeUrl: string;
    orderRef: string;
    amountKobo: number;
    reason: RefundReasonCode;
  };
  [MailType.SellerOrderRefunded]: {
    to: string;
    sellerName: string;
    storeName: string;
    orderRef: string;
    amountKobo: number;
    reason: RefundReasonCode;
    orderUrl: string;
  };
  [MailType.BuyerOrderShipped]: {
    to: string;
    buyerName: string;
    storeName: string;
    orderRef: string;
    note: string | null;
    photoUrl: string | null;
    trackingUrl: string;
  };
};
