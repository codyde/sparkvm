use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=ui/dist");
    println!("cargo:rerun-if-changed=guest/spark.ext4.gz");
    println!("cargo:rerun-if-changed=guest/ubuntu.ext4.gz");
    println!("cargo:rerun-if-changed=guest/alpine.ext4.gz");
    println!("cargo:rerun-if-changed=guest/arch.ext4.gz");
    let base = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("ui/dist");
    let mut names: Vec<_> = [
        "index.html",
        "site/index.html",
        "spark.svg",
        "ubuntu.svg",
        "alpine.svg",
        "arch.svg",
        "debian.svg",
        "install.sh",
        "og.png",
        "valley.svg",
        "licenses.txt",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    for file in
        fs::read_dir(base.join("assets")).expect("Build ui/ first (npm ci && npm run build)")
    {
        let file = file.unwrap();
        names.push(format!("assets/{}", file.file_name().to_str().unwrap()));
    }
    names.sort();
    let mut source = String::from("fn asset(path:&str)->Option<&'static [u8]>{ match path {\n");
    for name in names {
        source.push_str(&format!(
            "{name:?} => Some(include_bytes!({:?})),\n",
            base.join(&name)
        ));
    }
    source.push_str("_=>None }}");
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("assets.rs"),
        source,
    )
    .unwrap();
}
