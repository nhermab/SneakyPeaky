/*
 * Copyright (c) 2026 Nick Hermans UZ Leuven
 * SPDX-License-Identifier: MIT
 */
import React from 'react';
import AnatomyPanel from './panels/AnatomyPanel';

export default function getPanelModule({ servicesManager, commandsManager }) {
  return [
    {
      name: 'anatomy',
      iconName: 'tab-patient-info',
      iconLabel: 'Anatomy',
      label: 'Anatomy',
      component: props => (
        <AnatomyPanel
          {...props}
          servicesManager={servicesManager}
          commandsManager={commandsManager}
        />
      ),
    },
  ];
}
