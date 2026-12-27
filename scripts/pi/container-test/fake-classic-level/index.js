'use strict';
// A stand-in for Foundry's classic-level (a LevelDB binding) in the stage 14 container test: the "database" is a
// folder with a fake-docs.json, an array of [key, rawString] pairs, and the iterator yields them in order.
const fs = require('node:fs');
const path = require('node:path');

class ClassicLevel {
  constructor(location, options = {}) {
    this.location = location;
    this.options = options;
    this.entries = [];
  }

  async open() {
    const file = path.join(this.location, 'fake-docs.json');
    if (!fs.existsSync(file)) {
      if (this.options.createIfMissing === false)
        throw new Error(`fake classic-level: no database at ${this.location}`);
      return;
    }
    this.entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  async close() {}

  async put(key, value) {
    if (fs.existsSync('/tmp/fake-level-drop-put')) return; // a write that is lost: the caller must notice
    const at = this.entries.findIndex(([k]) => k === key);
    if (at < 0) this.entries.push([key, value]);
    else this.entries[at] = [key, value];
    fs.writeFileSync(path.join(this.location, 'fake-docs.json'), JSON.stringify(this.entries));
  }

  async *iterator() {
    for (const entry of this.entries) yield entry;
  }
}

module.exports = { ClassicLevel };
