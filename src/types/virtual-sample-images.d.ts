// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

// Local collections supplied by the Vite sample-images plugin.
declare module 'virtual:sample-images' {
  export interface SampleCollectionData {
    id: string;
    images: Record<string, string>;
  }
  export const collections: SampleCollectionData[];
}
