// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "TinyProjects",
    platforms: [.macOS(.v13)],
    products: [
        .library(name: "TinyProjectsKit", targets: ["TinyProjectsKit"]),
    ],
    targets: [
        .target(name: "TinyProjectsKit", path: "Sources/TinyProjectsKit"),
    ]
)
