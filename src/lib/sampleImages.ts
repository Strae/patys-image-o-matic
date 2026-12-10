// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { collections as collectionData } from 'virtual:sample-images';
import { DISPLAY_H, DISPLAY_W } from './target';

import { generateSampleImages, GENERATED_COLLECTION, GENERATED_SAMPLE_TITLES } from './generatedSamples';

const OTHER_CATEGORY = 'other';

export interface SampleCategory {
  id: string;
  label: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  featured: 'Featured',
  animals: 'Animals',
  nature: 'Nature',
  'architecture-interior': 'Architecture',
  travel: 'Travel',
  people: 'People',
  [OTHER_CATEGORY]: 'Other',
};
const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);

export interface SampleImage {
  id: string; // collection/category_number, e.g. "portraits/featured_2"
  collection: string;
  category: string;
  number: number;
  author?: string; // es. "Cal Rollins", dal suffisso del nome file
  url: string;
  label: string;
}

export interface SampleCollection {
  id: string; // cartella relativa a resources/
  label: string;
  categories: SampleCategory[];
  images: SampleImage[];
}

// "cal-rollins" -> "Cal Rollins"
function titleCase(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? titleCase(category);
}

// Se la stessa immagine esiste in piu formati (es. featured_4.jpg e featured_4.png)
// si tiene una sola voce, preferendo il JPG che e piu leggero
const FORMAT_PRIORITY = ['jpg', 'jpeg', 'png', 'gif'];
const NAME_PATTERN = /^([a-z0-9-]+)_(\d+)(?:_(.+))?$/i;

function parseImage(collection: string, file: string, url: string): SampleImage & { priority: number } {
  const dot = file.lastIndexOf('.');
  const stem = file.slice(0, dot);
  const priority = FORMAT_PRIORITY.indexOf(file.slice(dot + 1).toLowerCase());
  const match = NAME_PATTERN.exec(stem);
  if (match) {
    const [, category, numberPart, authorSlug] = match;
    const number = parseInt(numberPart, 10);
    return {
      id: `${collection}/${category}_${number}`,
      collection,
      category,
      number,
      author: authorSlug ? titleCase(authorSlug) : undefined,
      url,
      label: collection === GENERATED_COLLECTION ? GENERATED_SAMPLE_TITLES[number - 1] : `${categoryLabel(category)} ${number}`,
      priority,
    };
  }
  return { id: `${collection}/${stem}`, collection, category: OTHER_CATEGORY, number: 0, url, label: stem, priority };
}

function buildCollection(data: (typeof collectionData)[number]): SampleCollection {
  const byId = new Map<string, SampleImage & { priority: number }>();
  for (const [file, url] of Object.entries(data.images)) {
    const image = parseImage(data.id, file, url);
    const current = byId.get(image.id);
    if (!current || image.priority < current.priority) byId.set(image.id, image);
  }
  const images: SampleImage[] = [...byId.values()]
    .map(({ priority: _priority, ...image }) => image)
    .sort((a, b) => a.category.localeCompare(b.category) || a.number - b.number || a.label.localeCompare(b.label));
  const rank = (category: string) => {
    const index = CATEGORY_ORDER.indexOf(category);
    return index < 0 ? CATEGORY_ORDER.length - 1 : index; // sconosciute prima di "Other"
  };
  const categories = [...new Set(images.map((image) => image.category))]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((id) => ({ id, label: categoryLabel(id) }));
  return {
    id: data.id,
    label: data.id === GENERATED_COLLECTION ? 'Generated examples' : data.id,
    categories,
    images,
  };
}

export const SAMPLE_COLLECTIONS: SampleCollection[] = [
  buildCollection({ id: GENERATED_COLLECTION, images: generateSampleImages() }),
  ...collectionData.map(buildCollection),
];

export const GENERATED_SAMPLES = SAMPLE_COLLECTIONS[0].images;

export function sampleCredit(image: SampleImage): string | undefined {
  return image.author ? `Photo by ${image.author}` : undefined;
}

const loadedImages = new Map<string, HTMLImageElement>();
const pendingLoads = new Map<string, Promise<HTMLImageElement>>();

export function loadSampleImage(url: string): Promise<HTMLImageElement> {
  const loaded = loadedImages.get(url);
  if (loaded) return Promise.resolve(loaded);
  let pending = pendingLoads.get(url);
  if (!pending) {
    pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        loadedImages.set(url, img);
        pendingLoads.delete(url);
        resolve(img);
      };
      img.onerror = () => {
        pendingLoads.delete(url);
        reject(new Error(`Could not load image: ${url}`));
      };
      img.src = url;
    });
    pendingLoads.set(url, pending);
  }
  return pending;
}

/**
 * Immagine gia caricata, oppure null (e avvia il caricamento) per i render sincroni
 */
export function getLoadedSampleImage(url: string): HTMLImageElement | null {
  const loaded = loadedImages.get(url);
  if (!loaded) loadSampleImage(url).catch(() => undefined);
  return loaded ?? null;
}

/**
 * Disegna l'immagine a copertura (crop centrato) su un canvas width x height
 */
export function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width = DISPLAY_W,
  height = DISPLAY_H
) {
  const scale = Math.max(width / img.width, height / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
}
