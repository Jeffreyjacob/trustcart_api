export const publicStoreKey = (slug: string) => `pub:store:${slug}`;
export const publicProductKey = (slug: string, productId: string) =>
  `pub:product:${slug}:${productId}`;
