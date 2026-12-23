export enum MailType {
  VerifyEmail = 'verify-email',
  ResetPasswordEmail = 'reset-password',
  CreateStore = 'create-store',
}

export type MailJob = {
  outBoxId: string;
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
};
