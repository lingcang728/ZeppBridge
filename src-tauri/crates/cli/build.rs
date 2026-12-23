//! 开了 `web-ui` 就把仓库根的 dist/ 压好、列成一张表给 src/cmd_web.rs；没开什么也不做。

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    #[cfg(feature = "web-ui")]
    web_ui::embed();
}

#[cfg(feature = "web-ui")]
mod web_ui {
    use flate2::{write::GzEncoder, Compression};
    use std::fmt::Write as _;
    use std::io::Write as _;
    use std::path::{Path, PathBuf};
    use std::{env, fs};

    /// 官网才用得到的文件，不进程序。
    const SKIP: &[&str] = &["og-cover.png", "privacy.html"];
    /// 本来就压过的格式，再压只会更大。
    const PACKED: &[&str] = &["png", "webp", "jpg", "woff2", "gz"];

    pub fn embed() {
        let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("manifest dir"));
        let dist = root.join("../../../dist");
        println!("cargo:rerun-if-changed={}", dist.display());
        assert!(
            dist.join("index.html").is_file(),
            "the web-ui feature needs the built frontend: run `npm run build` first ({} is missing)",
            dist.join("index.html").display()
        );
        let out = PathBuf::from(env::var("OUT_DIR").expect("out dir"));
        let mut files = Vec::new();
        collect(&dist, &dist, &mut files);
        files.sort();
        let mut table = String::from("static ASSETS: &[(&str, bool, &[u8])] = &[\n");
        for (index, name) in files.iter().enumerate() {
            let bytes = fs::read(dist.join(name)).expect("read asset");
            let extension = name.rsplit('.').next().unwrap_or_default();
            let gzip = !PACKED.contains(&extension);
            let bytes = if gzip { compress(&bytes) } else { bytes };
            let file = out.join(format!("asset-{index}"));
            fs::write(&file, bytes).expect("write asset");
            writeln!(table, "    ({name:?}, {gzip}, include_bytes!({file:?})),").expect("table");
        }
        table.push_str("];\n");
        fs::write(out.join("web_assets.rs"), table).expect("write table");
    }

    fn compress(bytes: &[u8]) -> Vec<u8> {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::best());
        encoder.write_all(bytes).expect("compress asset");
        encoder.finish().expect("compress asset")
    }

    fn collect(root: &Path, dir: &Path, files: &mut Vec<String>) {
        for entry in fs::read_dir(dir).expect("read dist") {
            let path = entry.expect("read dist").path();
            if path.is_dir() {
                collect(root, &path, files);
                continue;
            }
            let name = path.strip_prefix(root).expect("inside dist");
            let name = name.to_str().expect("utf-8 file name").replace('\\', "/");
            if !SKIP.contains(&name.as_str()) {
                files.push(name);
            }
        }
    }
}
