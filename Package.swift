// swift-tools-version: 6.1
import PackageDescription

let package = Package(
    name: "SwBKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "SwBKit", targets: ["SwBKit"])],
    dependencies: [
        .package(url: "https://github.com/modelcontextprotocol/swift-sdk.git", exact: "0.12.1"),
    ],
    targets: [
        .target(
            name: "SwBKit",
            dependencies: [.product(name: "MCP", package: "swift-sdk")],
            path: "sdk/swift/Sources/SwBKit"
        ),
        .testTarget(
            name: "SwBKitTests",
            dependencies: ["SwBKit", .product(name: "MCP", package: "swift-sdk")],
            path: "sdk/swift/Tests/SwBKitTests"
        ),
    ]
)
