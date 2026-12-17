fn main() {
    // Embed trdr.ico into Trdr.exe (Windows only).
    #[cfg(windows)]
    {
        println!("cargo:rerun-if-changed=trdr.ico");
        let mut res = winresource::WindowsResource::new();
        res.set_icon("trdr.ico"); // resource id 1
        res.compile().expect("failed to embed trdr.ico");
    }
}
