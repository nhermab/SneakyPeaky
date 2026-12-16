/**
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 *
 * sneakyPeaky: in-browser anatomical navigation for CT stacks in OHIF.
 */

import { id } from './id';
import { getConfig } from './config';
import { createController } from './ohif/controller';
import { store } from './ohif/runtime';
import getCommandsModule from './getCommandsModule';
import getPanelModule from './getPanelModule';
import './ui/rail.css';

let controller = null;

const sneakyPeakyExtension = {
  id,

  onModeEnter({ servicesManager }) {
    const config = getConfig();
    if (!config.enabled) return;
    controller?.destroy();
    store.clear();
    store.setEnabled(config.showRail !== false);
    controller = createController({ servicesManager, store, config });
    servicesManager.services.toolbarService?.register?.([
      {
        id: 'SneakyPeaky',
        uiType: 'ohif.toolButton',
        props: {
          icon: 'tab-patient-info',
          label: 'Anatomy',
          tooltip: 'Show or hide the anatomy rail',
          commands: 'toggleAnatomyRail',
          evaluate: 'evaluate.action',
        },
      },
    ]);
  },

  onModeExit() {
    controller?.destroy();
    controller = null;
    store.clear();
  },

  getCommandsModule: params => getCommandsModule({ ...params, getController: () => controller }),
  getPanelModule,
};

export default sneakyPeakyExtension;
