export default {
  title: 'AI assistants',
  intro:
    'Already using an assistant such as Claude? Connect it to ActoGraph and ask it for a hand, in your own words. For example:',
  examples: {
    tidy: 'tidy up readings taken on the fly;',
    protocol: 'prepare an observation protocol;',
    results: 'produce statistics or a graph.',
  },
  control:
    'You stay in charge: nothing happens without your initial agreement, its recent changes can be undone, and you can turn access off whenever you like.',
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
  studentNotice:
    'With student access, graphs produced by your assistant carry the “Student access” mention and statistics point it out. A professional licence removes these mentions.',
  warning: {
    title: 'Allow your AI assistant?',
    access:
      'Your AI assistant will be able to read, create, modify and delete your chronicles without asking each time.',
    confirmations:
      'It is instructed to ask for your agreement before deleting a chronicle, emptying it, or going back over your own changes. You answer in a confirmation window or, depending on the application, in the conversation: the assistant then passes on your answer.',
    sharing: 'What it reads in your chronicles is sent to its provider.',
    undo: 'For 30 days, you can undo from this screen the last 30 changes of each chronicle and every large removal.',
    off: 'You can turn this access off at any time.',
    accept: 'I understand, allow',
    cancel: 'Do not allow',
  },
  disable: {
    title: 'Turn AI access off?',
    messageDesktop: 'Access is cut immediately and the key is deleted.',
    messageWeb: 'Access is cut immediately and all connected applications are signed out.',
    confirm: 'Turn access off',
    cancel: 'Keep access',
  },
  signInAgain: {
    title: 'For your security, sign in again',
    message:
      'You signed in more than 15 minutes ago. Sign in again: you will come back to these settings.',
    action: 'Sign in again',
    unsaved: 'Some readings are not saved yet. Check your internet connection, then try again.',
  },
  connect: {
    title: 'An application is asking for access to your ActoGraph chronicles',
    loading: 'Reading the request…',
    loadFailed: 'The request could not be read. Check your internet connection, then try again.',
    destination: 'Access would be given to',
    local: 'an application installed on this device',
    international: 'Internationalised address: it may imitate that of a known site.',
    details: 'Show the full address',
    metadata: 'Identity document of the application',
    recognized: 'recognised by ActoGraph',
    claims: 'It calls itself “{name}”.',
    unrecognized:
      'Application not recognised by ActoGraph: accept only if you have just started this connection yourself.',
    account: 'Your ActoGraph account',
    switchAccount: 'Not you? Change account',
    meaning: {
      title: 'If you allow it',
      access:
        'The application will be able to read, create, modify and delete your chronicles without asking you each time.',
      sharing: 'What it reads in your chronicles is sent to its provider.',
      confirmations:
        'It is instructed to ask for your agreement before deleting a chronicle, emptying it, or going back over your own changes: in a confirmation window, or in the conversation.',
      undo: 'For 30 days, you will be able to undo the last 30 changes of each chronicle and every large removal, in Preferences › AI assistants.',
      cut: 'You will be able to cut the access at any time in the same place.',
    },
    onlyIf:
      'Accept only if you started this connection yourself, a moment ago, from your AI application.',
    validMinutes: 'Request valid for another {count} min.',
    validSoon: 'Request valid for less than a minute.',
    deny: 'Refuse',
    approve: 'Allow',
    decisionFailed: 'Your answer could not be sent. Try again.',
    approved: 'Access allowed',
    denied: 'Access refused',
    goBack: 'You can go back to your AI application and close this tab.',
    invalidTitle: 'This request is no longer valid',
    invalid: 'Start the connection again from your AI application.',
    disabled:
      'Access for AI assistants is off for this account. If you started this connection yourself, turn it on in Preferences › AI assistants, then start again from your AI application.',
    loginTooOld: 'You signed in more than 15 minutes ago. You will come back to this request right after.',
    openApp: 'Open ActoGraph',
    signInNotice:
      'Sign in to answer the request from your AI application. Signing in here ends your ActoGraph session on your other devices.',
  },
  connections: {
    title: 'Connected applications',
    empty:
      'None yet. To connect yours, copy the address below into its settings: it will then ask for your agreement.',
    loadFailed: 'The list could not be read.',
    address: 'Address to give to your AI application',
    new: 'New connection',
    local: 'Application installed on one of your devices',
    recognized: 'recognised by ActoGraph',
    claims: 'Calls itself “{name}”',
    unrecognized: 'Not recognised by ActoGraph',
    createdAt: 'Connected on {date}',
    lastUsedAt: 'Last used on {date}',
    neverUsed: 'Not used yet',
    expiresAt: 'Access valid until {date}',
    cut: 'Cut access',
    cutLabel: 'Cut access: {where}',
    cutTitle: 'Cut this access?',
    cutMessage: '{where}: this application will no longer have access to your chronicles.',
    cutDone: 'Access cut.',
    cutFailed: 'The access could not be cut. Try again.',
  },
  desktop: {
    listening: 'Ready. Open ActoGraph before or after your AI assistant; it must stay open while they work.',
    stopped: 'Access is on, but ActoGraph is not listening yet. Refresh in a moment.',
    errors: {
      'listen-failed':
        'ActoGraph could not open local access. An antivirus or a firewall may be blocking it.',
      'endpoint-file-failed':
        'ActoGraph could not write the file that lets your AI find it. Check the available disk space.',
      internal: 'Access could not start. Restart ActoGraph.',
    },
    refresh: 'Refresh status',
    noKey: 'One thing left, connecting your assistant: create a key, then paste the text prepared by ActoGraph into its settings.',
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
    keyOnce:
      'Your configuration blocks below already contain the key. Copy a block now: the key will not be shown again.',
    keyPlaceholder: 'PASTE_YOUR_KEY_HERE',
    configTitle: 'Text to paste into your assistant',
    configWithoutKey:
      'This block is incomplete: the key is no longer shown. A new key replaces the old one: then copy the block again into each assistant already set up.',
    newKeyForConfig: 'Create a new key to get a complete block',
    configFailed: 'ActoGraph could not prepare the configuration.',
    moved: 'If you move ActoGraph, copy the configuration block again.',
    issues: {
      translocated:
        'macOS is running ActoGraph from a temporary location. Quit ActoGraph, move it to the Applications folder, open it again, then come back here.',
      extracted:
        'FUSE is missing on this system: some assistants will not be able to launch ActoGraph. Install it (“libfuse2” package), open ActoGraph again, then copy the block.',
    },
    shells: {
      posix: 'Terminal',
      powershell: 'PowerShell',
      cmd: 'Command Prompt (cmd)',
    },
    client: 'Your assistant',
    anyClient:
      'Any MCP application installed on this computer and able to launch a command: Claude Desktop, Claude Code, Cursor, VS Code… If yours is not in the list, choose “Other application”.',
    otherClient: 'Other application',
    fields: {
      command: 'Command',
      argument: 'Argument',
      variable: 'Environment variable {name}',
    },
    hints: {
      'claude-desktop':
        'In Claude Desktop: Settings, Developer, Edit Config. Paste this text, then restart Claude.',
      'claude-code': 'Paste the command into your terminal.',
      cursor: 'Paste this text into the .cursor/mcp.json file of your home folder.',
      vscode: 'In VS Code, run the command “MCP: Open User Configuration”, then paste this text.',
      other: 'Copy these values into the MCP settings of your application (local server, “stdio”).',
    },
    merge: 'If the file already lists other servers, add only the {name} entry.',
  },
  history: {
    title: 'Latest changes by your assistant',
    refresh: 'Refresh',
    loadFailed: 'The list could not be read.',
    deletedChronicle: 'Chronicle that no longer exists',
    status: { undone: 'Undone' },
    kinds: {
      create: 'Creation',
      modify: 'Change',
      delete: 'Moved to trash',
      undo: 'Undo',
    },
    tools: {
      actograph_guide: 'Guide read',
      list_chronicles: 'Chronicles listed',
      get_chronicle: 'Chronicle read',
      get_readings: 'Readings read',
      get_statistics: 'Statistics read',
      render_graph: 'Graph created',
      export_chronicle: 'Chronicle exported',
      history: 'History read',
      create_chronicle: 'Chronicle created',
      add_readings: 'Readings added',
      edit_readings: 'Readings changed',
      edit_protocol: 'Protocol changed',
      edit_chronicle: 'Chronicle details changed',
      delete_chronicles: 'Chronicle moved to trash',
      undo: 'Undo',
    },
    keep: 'Not happy with a change? You can undo it here, for 30 days.',
    by: 'by {name}',
    byYou: 'by you',
    detail: 'Details',
    summary: 'Technical summary:',
    blocked: {
      later: 'To undo this change, first undo the more recent ones on this chronicle.',
      expired: 'Can no longer be undone: too old, or chronicle deleted by you.',
    },
    restore: 'Restore the chronicle',
    restoreLabel: 'Restore the chronicle: {name}',
    restored: 'Chronicle restored.',
    undoLabel: 'Undo: {action}',
    undone: 'Change undone.',
    undoneManual: 'Change undone, along with what you had changed since.',
    undoneDisplay:
      'Change undone. Colours and display settings changed since have also gone back.',
    undoneManualDisplay:
      'Change undone, along with what you had changed since, including colours and display settings.',
    undoneHere: 'To get them back, use “Undo” on the new “Undo” line.',
    undoneElsewhere: 'To get them back, undo this undo in Preferences › AI assistants.',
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
