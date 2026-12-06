import { Plugin } from "@opencode/plugin/gui"
import { definition } from "./gui/definition.js"
import { setup } from "./gui/window.js"

// Entry point of the `./gui-experimental` bundle (built to dist/gui-experimental.cjs).
export default Plugin.define({ ...definition, setup })
