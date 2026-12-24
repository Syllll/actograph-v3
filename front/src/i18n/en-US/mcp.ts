export default {
  title: 'AI assistants (MCP)',
  intro: 'Let your AI assistant (Claude, ChatGPT, Cursor…) work on your chronicles.',
  enable: 'Allow my AI assistant',
  undo: 'Undo',
  retry: 'Try again',
  copy: 'Copy',
  copied: 'Copied.',
  copyFailed: 'Could not copy. Select the text and copy it.',
  loadFailed: 'These settings could not be read.',
  saveFailed: 'The setting could not be changed. Try again.',
  notEntitled: 'This feature requires a professional licence.',
  statusUnknown:
    'This feature requires a professional licence, and yours could not be checked. Sign out, sign in again, then come back here.',
  turnOff: 'Turn access off',
  warning: {
    title: 'Allow your AI assistant?',
    access:
      'Your AI assistant will be able to read, create, modify and delete your chronicles without asking each time.',
    confirmations:
      'Three actions will still ask for your confirmation: deleting a chronicle, emptying it, and going back over your own changes.',
    undo: 'Everything it does can be undone from this screen, for 30 days.',
    off: 'You can turn this access off at any time.',
    accept: 'I understand, allow',
    cancel: 'Do not allow',
  },
  disable: {
    title: 'Turn AI access off?',
    messageDesktop: 'Access is cut immediately and the key is deleted.',
    messageWeb: 'Access is cut immediately and connected applications are signed out.',
    confirm: 'Turn access off',
    cancel: 'Keep access',
  },
  desktop: {
    listening: 'Ready. ActoGraph must stay open for your AI to work.',
    stopped: 'Access is on, but ActoGraph is not listening yet. Refresh in a moment.',
    errors: {
      'listen-failed':
        'ActoGraph could not open local access. An antivirus or a firewall may be blocking it.',
      'endpoint-file-failed':
        'ActoGraph could not write the file that lets your AI find it. Check the available disk space.',
      internal: 'Access could not start. Restart ActoGraph.',
    },
    refresh: 'Refresh status',
    noKey: 'Create a key, then paste the configuration into your assistant.',
    keyCreated: 'Key created on {date}.',
    keyUsed: 'Last used on {date}.',
    keyUnused: 'Not used yet.',
    createKey: 'Create the key',
    newKey: 'New key',
    newKeyTitle: 'Create a new key?',
    newKeyMessage:
      'The current key will stop working. You will have to paste the new configuration into your assistant.',
    keyFailed: 'The key could not be created. Try again.',
    keyLabel: 'Your key',
    keyOnce: 'Copy it now: you will not see it again.',
    keyPlaceholder: 'PASTE_YOUR_KEY_HERE',
    configTitle: 'Configuration to paste',
    configWithoutKey:
      'The key is no longer shown. Replace {placeholder} with yours, or create a new one.',
    configFailed: 'ActoGraph could not prepare the configuration.',
    client: 'Your assistant',
    hints: {
      'claude-desktop':
        'In Claude Desktop: Settings, Developer, Edit Config. Paste this text, then restart Claude.',
      'claude-code': 'Paste this command into a terminal.',
      cursor: 'Paste this text into the .cursor/mcp.json file of your home folder.',
      vscode: 'In VS Code, run the command “MCP: Open User Configuration”, then paste this text.',
    },
    merge: 'If the file already lists other servers, add only the {name} entry.',
  },
  history: {
    title: 'What the AI did',
    refresh: 'Refresh',
    empty: 'Nothing yet.',
    loadFailed: 'The list could not be read.',
    deletedChronicle: 'Chronicle that no longer exists',
    status: { undone: 'Undone' },
    kinds: {
      create: 'Creation',
      modify: 'Change',
      delete: 'Moved to trash',
      undo: 'Undo',
    },
    undoLabel: 'Undo: {summary}',
    undone: 'Change undone.',
    undoneManual:
      'Change undone, along with what you had changed since. Undo this undo to get it back.',
    laterTitle: 'Undo the later changes too?',
    laterMessage:
      'The AI has changed this chronicle since. Going back to this state also undoes its more recent changes.',
    laterConfirm: 'Undo all',
    laterCancel: 'Undo nothing',
    errors: {
      RECORDING_IN_PROGRESS:
        'This chronicle is being recorded. End the recording, then try again.',
      UNDO_EXPIRED: 'ActoGraph no longer keeps the state before this change.',
      ALREADY_UNDONE: 'This change is already undone.',
      CHRONICLE_QUOTA_REACHED:
        'You have reached the maximum number of chronicles. Delete one, then try again.',
      other: 'The change could not be undone. Try again.',
    },
  },
  notice: {
    changed: 'Your AI changed this chronicle',
    undone: 'This chronicle went back to an earlier state',
    deleted: 'This chronicle is in the trash',
    changedMessage:
      'What you see is out of date. Reload the chronicle to keep editing it.',
    deletedMessage: 'It is no longer in your chronicles. Close it to continue.',
    deletedByAssistant: 'Your AI has just deleted it. You can undo, or close it.',
    panelMessage: 'Reload it from the main ActoGraph window to continue.',
    panelDeletedMessage: 'Close it from the main ActoGraph window.',
    failed: 'The chronicle could not be reloaded. Try again.',
    reload: 'Reload',
    undoChange: 'Undo this change',
    undoDelete: 'Undo the deletion',
    close: 'Close the chronicle',
  },
  toast: {
    create: 'Your AI created a chronicle. | Your AI created {count} chronicles.',
    modify: 'Your AI changed a chronicle. | Your AI changed {count} chronicles.',
    delete:
      'Your AI moved a chronicle to the trash. | Your AI moved {count} chronicles to the trash.',
    undoFailed:
      'The undo did not complete. Open Preferences, AI assistants, to see what was done.',
  },
};
