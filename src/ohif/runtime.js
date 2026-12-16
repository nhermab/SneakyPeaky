/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import { createStore } from './store.js';

/** The one store shared by the viewport rails, the panel and the commands. */
export const store = createStore();
