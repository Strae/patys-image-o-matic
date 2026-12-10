// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { LitElement } from 'lit';

// Studio components use the application's shared Tailwind stylesheet.
export abstract class PimElement extends LitElement {
  protected createRenderRoot() {
    this.style.display = 'contents';
    return this;
  }
}
