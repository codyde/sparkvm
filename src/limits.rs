//! Keeps one visitor from using up the shared network relay.
use std::{
    collections::HashMap,
    net::{IpAddr, Ipv6Addr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

const SHARED: usize = 512;
const PER_VISITOR: usize = 32;
const BYTES: u64 = 2 * 1024 * 1024 * 1024;
const WINDOW: Duration = Duration::from_secs(3600);

struct Usage {
    open: usize,
    bytes: u64,
    since: Instant,
}
impl Usage {
    fn roll(&mut self, now: Instant) {
        if now.duration_since(self.since) >= WINDOW {
            self.bytes = 0;
            self.since = now;
        }
    }
}

pub struct Limits {
    shared: Arc<Semaphore>,
    visitors: Mutex<HashMap<IpAddr, Usage>>,
}

#[derive(Debug, PartialEq)]
pub enum Refused {
    Busy,
    Data,
}

/// One DNS lookup or TCP connection. Dropping it frees the slot.
pub struct Slot {
    _permit: OwnedSemaphorePermit,
    limits: Arc<Limits>,
    visitor: Option<IpAddr>,
}

impl Limits {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            shared: Arc::new(Semaphore::new(SHARED)),
            visitors: Mutex::default(),
        })
    }

    /// Without a visitor address, only the shared limit applies.
    pub fn acquire(
        self: &Arc<Self>,
        visitor: Option<IpAddr>,
    ) -> std::result::Result<Slot, Refused> {
        let permit = self
            .shared
            .clone()
            .try_acquire_owned()
            .map_err(|_| Refused::Busy)?;
        let visitor = visitor.map(network);
        if let Some(ip) = visitor {
            let now = Instant::now();
            let mut visitors = self.visitors.lock().unwrap();
            if visitors.len() >= 4096 {
                visitors.retain(|_, u| u.open > 0 || now.duration_since(u.since) < WINDOW);
            }
            let usage = visitors.entry(ip).or_insert(Usage {
                open: 0,
                bytes: 0,
                since: now,
            });
            usage.roll(now);
            if usage.bytes >= BYTES {
                return Err(Refused::Data);
            }
            if usage.open >= PER_VISITOR {
                return Err(Refused::Busy);
            }
            usage.open += 1;
        }
        Ok(Slot {
            _permit: permit,
            limits: self.clone(),
            visitor,
        })
    }
}

impl Slot {
    /// Counts relayed bytes. False once the visitor's allowance is used up.
    pub fn count(&self, bytes: usize) -> bool {
        let Some(ip) = self.visitor else { return true };
        let mut visitors = self.limits.visitors.lock().unwrap();
        let Some(usage) = visitors.get_mut(&ip) else {
            return true;
        };
        usage.roll(Instant::now());
        usage.bytes += bytes as u64;
        usage.bytes < BYTES
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        if let Some(ip) = self.visitor
            && let Some(usage) = self.limits.visitors.lock().unwrap().get_mut(&ip)
        {
            usage.open -= 1;
        }
    }
}

/// An IPv6 visitor usually controls a whole /64, so count that as one.
fn network(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => Ipv6Addr::from_bits(v6.to_bits() & !(u64::MAX as u128)).into(),
        v4 => v4,
    }
}

#[test]
fn one_visitor_cannot_take_every_slot() {
    let limits = Limits::new();
    let a = Some("203.0.113.1".parse().unwrap());
    let b = Some("203.0.113.2".parse().unwrap());
    let mut held: Vec<_> = (0..PER_VISITOR)
        .map(|_| limits.acquire(a).ok().unwrap())
        .collect();
    assert_eq!(limits.acquire(a).err(), Some(Refused::Busy));
    assert!(limits.acquire(b).is_ok());
    held.pop();
    assert!(limits.acquire(a).is_ok());
}

#[test]
fn data_allowance_is_per_visitor_and_resets() {
    let limits = Limits::new();
    let ip: IpAddr = "203.0.113.1".parse().unwrap();
    let slot = limits.acquire(Some(ip)).ok().unwrap();
    assert!(slot.count(1));
    assert!(!slot.count(BYTES as usize));
    assert_eq!(limits.acquire(Some(ip)).err(), Some(Refused::Data));
    assert!(limits.acquire(Some("203.0.113.2".parse().unwrap())).is_ok());
    limits.visitors.lock().unwrap().get_mut(&ip).unwrap().since -= WINDOW;
    assert!(limits.acquire(Some(ip)).is_ok());
}

#[test]
fn ipv6_visitors_are_grouped() {
    let n = |s: &str| network(s.parse().unwrap());
    assert_eq!(n("2001:db8:1:2::1"), n("2001:db8:1:2:ffff::9"));
    assert_ne!(n("2001:db8:1:2::1"), n("2001:db8:1:3::1"));
    assert_eq!(n("::ffff:203.0.113.1"), n("203.0.113.1"));
}

#[test]
fn without_an_address_only_the_shared_limit_applies() {
    let limits = Limits::new();
    let held: Vec<_> = (0..SHARED)
        .map(|_| limits.acquire(None).ok().unwrap())
        .collect();
    assert!(held[0].count(BYTES as usize));
    assert_eq!(limits.acquire(None).err(), Some(Refused::Busy));
}
