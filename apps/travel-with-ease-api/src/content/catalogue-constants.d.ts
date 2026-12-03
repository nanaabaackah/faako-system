export interface PublicCatalogueOption {
  readonly value: string;
  readonly label: string;
}

export const packageOccasions: readonly PublicCatalogueOption[];
export const enquiryTypes: readonly PublicCatalogueOption[];
export function serviceSlug(heading: string): string;
