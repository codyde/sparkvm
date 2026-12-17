import '@fontsource-variable/inter'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@xterm/xterm/css/xterm.css'
import './style.css'
import init, { SparkVM } from './generated/sparkvm_ui.js'
import { bind } from './bridge.js'

init().then(() => bind(new SparkVM()))
