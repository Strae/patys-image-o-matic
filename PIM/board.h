// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

#pragma once

// Select the display profile from the ESP32 chip target.
// Include this after <Arduino_GFX_Library.h>.
#if defined(CONFIG_IDF_TARGET_ESP32C6)
#include "board_waveshare_c6_lcd13.h"
#elif defined(CONFIG_IDF_TARGET_ESP32)
#include "board_esp32_32e_4inch.h"
#else
#error "Unsupported board. Select ESP32C6 Dev Module or ESP32 Dev Module, or add a board_*.h configuration."
#endif
