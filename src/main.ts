// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { createTheme } from 'nui.sh.litcomponents/theme';
import './App';
import './index.css';

// Apply a local theme before any component can load the default web fonts.
createTheme().apply().setScheme('dark');

document.getElementById('root')!.append(document.createElement('pim-app'));
