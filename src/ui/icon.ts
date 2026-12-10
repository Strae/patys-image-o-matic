// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { createElement, type IconNode } from 'lucide';
import { guard } from 'lit/directives/guard.js';

export function icon(shape: IconNode, classes = '') {
  return guard([shape, classes], () => createElement(shape, { class: classes, 'aria-hidden': 'true' }));
}
