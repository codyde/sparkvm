use js_sys::{Array, Date};
use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;

// Keep large emulator buffers in the browser; Rust passes ownership by handle.
#[wasm_bindgen(raw_module = "../bridge.js")]
extern "C" {
    fn spawn(id: u32, capture: JsValue, distro: &str);
    fn select(id: u32);
    fn destroy(id: u32);
    fn booted(id: u32);
    fn send(id: u32, kind: &str, data: &str);
    fn write(id: u32, text: &str);
    fn save(key: &str, capture: JsValue);
    fn load(key: &str);
    fn remove(key: &str);
    fn notify(text: &str);
    fn html(id: &str, content: &str);
    fn refresh(status: &str, busy: bool);
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Status {
    Starting,
    Running,
    Paused,
    Error,
}
#[derive(Clone, Copy, PartialEq)]
enum Operation {
    Toggle,
    Snapshot,
    Fork,
}

const DISTROS: [&str; 4] = ["ubuntu24", "debian13", "alpine322", "archarm"];
struct Machine {
    distro: &'static str,
    status: Status,
    pending: Option<Operation>,
    boot_log: String,
    since: f64,
    elapsed: f64,
    startup: u64,
}
impl Machine {
    fn new(now: f64, distro: &'static str) -> Self {
        Self {
            distro,
            status: Status::Starting,
            pending: None,
            boot_log: String::new(),
            since: now,
            elapsed: 0.,
            startup: 0,
        }
    }
    fn begin(&mut self, op: Operation) -> bool {
        if self.pending.is_some() || !matches!(self.status, Status::Running | Status::Paused) {
            return false;
        }
        self.pending = Some(op);
        true
    }
    fn transition(&mut self, status: Status, now: f64) {
        match self.status {
            Status::Starting => self.startup = (now - self.since) as u64,
            Status::Running => self.elapsed += now - self.since,
            _ => {}
        }
        self.since = now;
        self.status = status;
        self.pending = None;
    }
    fn uptime(&self, now: f64) -> u64 {
        let ms = self.elapsed
            + if self.status == Status::Running {
                now - self.since
            } else {
                0.
            };
        (ms / 1000.) as u64
    }
}

#[wasm_bindgen]
#[derive(Default)]
pub struct SparkVM {
    vms: BTreeMap<u32, Machine>,
    active: u32,
    next: u32,
    snapshots: Vec<String>,
}

impl SparkVM {
    fn create(&mut self, capture: JsValue, distro: &'static str) {
        self.next += 1;
        self.active = self.next;
        self.vms
            .insert(self.active, Machine::new(Date::now(), distro));
        spawn(self.active, capture, distro);
        select(self.active);
    }
    fn render(&self) {
        let vm = &self.vms[&self.active];
        let name = format!("spark-{:02}", self.active);
        html("name", &name);
        html("crumb", &name);
        html("count", &self.vms.len().to_string());
        html("machines",&self.vms.iter().map(|(&id,m)|{
            let class=if id==self.active {"selected"}else{""};
            format!(r#"<button data-machine="{id}" class="{class}"><i data-lucide="box"></i>spark-{id:02}<span class="spacer"></span><span class="dot {:?}" title="{:?}"></span></button>"#,m.status,m.status)
        }).collect::<String>());
        let mut bytes = 0u64;
        let mut list = String::new();
        for (i, key) in self.snapshots.iter().enumerate() {
            let parts: Vec<_> = key.split(':').collect();
            let [_, id, stamp, size] = parts.as_slice() else {
                continue;
            };
            let (Ok(id), Ok(stamp), Ok(size)) =
                (id.parse::<u32>(), stamp.parse::<u64>(), size.parse::<u32>())
            else {
                continue;
            };
            bytes += u64::from(size);
            let date = Date::new(&JsValue::from_f64(stamp as f64));
            let time = format!(
                "{:02}:{:02}:{:02}",
                date.get_hours(),
                date.get_minutes(),
                date.get_seconds()
            );
            list.push_str(&format!(r#"<div><button data-load="{i}" title="Restore as new machine"><i data-lucide="camera"></i>spark-{id:02} · {time}</button><button data-delete="{i}" aria-label="Delete snapshot"><i data-lucide="trash-2"></i></button></div>"#));
        }
        if list.is_empty() {
            list.push_str(
                r#"<div class="empty"><i data-lucide="camera"></i>No snapshots yet</div>"#,
            )
        }
        html("snapshots", &list);
        html("saved", &self.snapshots.len().to_string());
        html(
            "usage",
            &format!("{:.1} MB in snapshots", bytes as f64 / 1048576.),
        );
        let status = format!("{:?}", vm.status);
        html(
            "status",
            &format!(r#"<span class="dot {status}"></span>{status}"#),
        );
        html(
            "toggle",
            if vm.status == Status::Paused {
                r#"<i data-lucide="play"></i>Resume"#
            } else {
                r#"<i data-lucide="pause"></i>Pause"#
            },
        );
        let time = match vm.status {
            Status::Starting => "Starting…".into(),
            Status::Error => "Startup failed".into(),
            _ => format!("{} ms startup", vm.startup),
        };
        html("boot", &time);
        self.tick();
        refresh(&status, vm.pending.is_some());
    }
}

#[wasm_bindgen]
impl SparkVM {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        let mut app = Self::default();
        app.create(JsValue::UNDEFINED, DISTROS[0]);
        app.render();
        app
    }
    pub fn tick(&self) {
        let s = self.vms[&self.active].uptime(Date::now());
        html(
            "time",
            &format!("{}:{:02}:{:02} uptime", s / 3600, s / 60 % 60, s % 60),
        );
    }
    pub fn inventory(&mut self, keys: Array) {
        self.snapshots = keys
            .iter()
            .filter_map(|k| k.as_string())
            .filter(|k| k.split_once(':').is_some_and(|(d, _)| DISTROS.contains(&d)))
            .rev()
            .collect();
        self.render();
    }
    pub fn action(&mut self, action: &str, index: u32) {
        let id = self.active;
        let exists = self.vms.contains_key(&index);
        let vm = self.vms.get_mut(&id).unwrap();
        match action {
            "new" => {
                if let Some(distro) = DISTROS.get(index as usize) {
                    self.create(JsValue::UNDEFINED, distro)
                }
            }
            "select" if exists => {
                self.active = index;
                select(index)
            }
            "remove" if vm.pending.is_none() => {
                destroy(id);
                self.vms.remove(&id);
                if let Some((&last, _)) = self.vms.last_key_value() {
                    self.active = last;
                    select(last)
                } else {
                    self.create(JsValue::UNDEFINED, DISTROS[0])
                }
            }
            "load" | "delete" => {
                if let Some(key) = self.snapshots.get(index as usize) {
                    if action == "load" {
                        load(key)
                    } else {
                        remove(key)
                    }
                }
            }
            "toggle" if vm.begin(Operation::Toggle) => send(id, "toggle", ""),
            "snapshot" if vm.begin(Operation::Snapshot) => send(id, "capture", ""),
            "fork" if vm.begin(Operation::Fork) => send(id, "capture", ""),
            _ => return,
        }
        self.render();
    }
    pub fn input(&self, id: u32, text: &str) {
        if let Some(vm) = self.vms.get(&id)
            && vm.status == Status::Running
            && vm.pending.is_none()
        {
            send(id, "input", text);
        }
    }
    pub fn event(&mut self, id: u32, kind: &str, value: JsValue, bytes: u32) {
        if kind == "restore" {
            if let Some(distro) = DISTROS.get(id as usize) {
                self.create(value, distro);
            }
            self.render();
            return;
        }
        let Some(vm) = self.vms.get_mut(&id) else {
            return;
        };
        match kind {
            "data" if vm.status == Status::Starting => {
                let text = value.as_string().unwrap_or_default();
                write(id, &text);
                vm.boot_log.push_str(&text);
                if vm.boot_log.contains("unkernel base shell") {
                    vm.transition(Status::Error, Date::now());
                    booted(id);
                    write(
                        id,
                        "\r\nGuest disk failed to boot. Create a new machine to retry.\r\n",
                    );
                    self.render();
                } else if vm.boot_log.contains("root@sparkvm") && vm.boot_log.contains(" # ") {
                    vm.transition(Status::Running, Date::now());
                    booted(id);
                    self.render();
                }
                return;
            }
            "data" => {
                write(id, &value.as_string().unwrap_or_default());
                return;
            }
            "restored" => {
                vm.transition(Status::Running, Date::now());
                booted(id);
            }
            "running" => vm.transition(
                if value.is_truthy() {
                    Status::Running
                } else {
                    Status::Paused
                },
                Date::now(),
            ),
            "error" => {
                vm.transition(Status::Error, Date::now());
                write(
                    id,
                    &format!(
                        "\r\n\x1b[31m{}\x1b[0m",
                        value.as_string().unwrap_or_default()
                    ),
                );
            }
            "capture" => match vm.pending.take() {
                Some(Operation::Snapshot) => save(
                    &format!("{}:{id}:{}:{bytes}", vm.distro, Date::now() as u64),
                    value,
                ),
                Some(Operation::Fork) => {
                    let distro = vm.distro;
                    self.create(value, distro);
                    notify(&format!("Forked spark-{id:02} · guest hostname preserved"));
                }
                _ => return,
            },
            _ => return,
        }
        self.render();
    }
}
