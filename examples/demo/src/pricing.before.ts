export function shippingFee(subtotal: number): number {
  if (subtotal >= 50) {
    return 0;
  }
  return 5;
}

export function discountRate(tier: string): number {
  return tier === 'gold' ? 0.1 : 0;
}
