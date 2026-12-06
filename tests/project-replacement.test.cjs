const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

const appSource = readFileSync(new URL('file://' + __dirname + '/../app.js'), 'utf8');
const coreSource = readFileSync(new URL('file://' + __dirname + '/../core.js'), 'utf8');

function loadEditor() {
  const elements = new Map();
  const canvasContext = {
    drawImage() {},
    getImageData() { return { data: new Uint8ClampedArray(8 * 8 * 4) }; },
  };
  const document = {
    querySelector() { return null; },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {
        open: true,
        disabled: false,
        value: '8',
        close() { this.open = false; },
        getContext() { return canvasContext; },
      });
      return elements.get(id);
    },
    createElement() { return { getContext: () => canvasContext }; },
  };
  const window = { matchMedia: () => ({ matches: false }) };
  const scope = vm.createContext({ window, document, console });
  vm.runInContext(coreSource, scope);

  // Exercise the real submission handlers while isolating UI rendering and file decoding.
  vm.runInContext(appSource.replace(/  init\(\);\s*\}\)\(\);\s*$/, `
    state.project = createBlankProject("Edited project", 8, 8, 1);
    state.pristine = false;
    const prompts = [];
    const commits = [];
    askConfirm = (options) => {
      prompts.push(options);
      return Promise.resolve(window.allowReplacement);
    };
    setProject = (project, options) => {
      commits.push({ project, options });
      state.project = project;
      state.pristine = options.pristine;
      return true;
    };
    projectFromStoredData = async () => ({
      project: createBlankProject("Imported JSON", 8, 8, 1),
      editor: { activeLayer: 0 },
    });
    clearPendingImport = () => { state.pendingImport = null; };
    updateImportValidation = () => { dom.importConfirmBtn.disabled = false; };
    isSmallViewport = () => false;
    toast = () => {};
    dom.confirmDialog.open = false;
    dom.newName.value = "New project";
    dom.newSlices.value = "1";
    dom.importCount.value = "1";
    state.pendingImport = { width: 8, height: 8, image: {}, filename: "replacement.png" };
    window.fixture = { state, dom, prompts, commits, submitNewProject,
      submitPngImport, importProjectFile, loadSampleById };
  })();`), scope);
  return { window, ...window.fixture };
}

const event = { preventDefault() {} };
const variants = [
  ['New project', (editor) => editor.submitNewProject(event)],
  ['PNG import', (editor) => editor.submitPngImport(event)],
  ['JSON import', (editor) => editor.importProjectFile({ size: 2, text: async () => '{}' })],
  ['Load sample', (editor) => editor.loadSampleById('mushroom')],
];

for (const [label, replace] of variants) {
  test(label + ': cancelling preserves an edited project even with no painted voxels', async () => {
    const editor = loadEditor();
    editor.window.allowReplacement = false;
    const original = editor.state.project;
    await replace(editor);
    assert.equal(editor.state.project, original);
    assert.equal(editor.commits.length, 0);
    assert.equal(editor.prompts.length, 1);
    assert.match(editor.prompts[0].message, /Edited project/);
  });
  test(label + ': approval replaces the edited project', async () => {
    const editor = loadEditor();
    editor.window.allowReplacement = true;
    await replace(editor);
    assert.equal(editor.prompts.length, 1);
    assert.equal(editor.commits.length, 1);
    assert.notEqual(editor.state.project.name, 'Edited project');
  });
  test(label + ': pristine sample is replaceable without prompting', async () => {
    const editor = loadEditor();
    editor.state.pristine = true;
    await replace(editor);
    assert.equal(editor.prompts.length, 0);
    assert.equal(editor.commits.length, 1);
  });
}

test('PNG import can be retried after cancellation without choosing the file again', async () => {
  const editor = loadEditor();
  editor.window.allowReplacement = false;
  const pending = editor.state.pendingImport;
  await editor.submitPngImport(event);
  assert.equal(editor.state.pendingImport, pending);
  assert.equal(editor.dom.importDialog.open, true);
  assert.equal(editor.dom.importConfirmBtn.disabled, false);

  editor.window.allowReplacement = true;
  await editor.submitPngImport(event);
  assert.equal(editor.commits.length, 1);
  assert.equal(editor.state.pendingImport, null);
  assert.equal(editor.dom.importDialog.open, false);
});
