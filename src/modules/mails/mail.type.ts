export enum MailType {
  VerifyEmail = 'verify-email',
  ResetPasswordEmail = 'reset-password',
  CreateStore = 'create-store',
  BuyerOrderConfirmed = 'buyer-order-confirmed',
  SellerOrderRecieved = 'seller-order-recieved',
}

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
};
