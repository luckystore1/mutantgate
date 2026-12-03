export function shippingFee(subtotal: number): number {
  if (subtotal >= 50) {
    return 0;
  }
  const base = subtotal > 20 ? 5 : 8;
  return base;
}

export function discountRate(tier: string): number {
  return tier === 'gold' ? 0.1 : 0;
}
