fn main() {
    // Embed trdr.ico into Trdr.exe whenever the TARGET is Windows.
    // (#[cfg(windows)] would check the build machine, so a Linux -> Windows
    // cross-build with mingw would silently skip the icon.)
    println!("cargo:rerun-if-changed=trdr.ico");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("trdr.ico"); // resource id 1, used by app_icon() in main.rs
        res.compile().expect("failed to embed trdr.ico (cross-builds need x86_64-w64-mingw32-windres)");
    }
}
