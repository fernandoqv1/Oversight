// Continuity Camera bridge for Oversight Desktop on macOS.
//
// Electron cannot offer the system "Import from iPhone or iPad" menu (Take
// Photo / Scan Documents), because AppKit only fills it in for a native menu
// item backed by a native responder. This helper provides both: it shows that
// menu at the mouse pointer, and when the inspector picks an action the iPhone
// opens its camera or live document scanner and the result comes back here,
// where it is written into the output folder for the app to pick up.
//
// Usage:  continuity-scan <output-dir>     show the menu, wait for one result
//         continuity-scan --list           print the devices/actions offered
//
// Output: one JSON object per line on stdout.
//   {"event":"waiting"}                       an action was chosen on the Mac
//   {"event":"file","path":"…","name":"…"}    one per received document/photo
//   {"event":"cancelled"}                     menu dismissed without a choice
//   {"event":"error","code":"…","message":"…"}
//
// Built by scripts/build-mac-helpers.js (needs the Xcode command line tools).
import AppKit

let arguments = CommandLine.arguments
let listOnly = arguments.count > 1 && arguments[1] == "--list"
let outputDir = arguments.count > 1 && !listOnly ? arguments[1] : ""
let resultTimeoutSeconds: TimeInterval = 10 * 60

func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object),
          let line = String(data: data, encoding: .utf8) else { return }
    print(line)
    fflush(stdout)
}

/// Receives what the iPhone sends back. AppKit asks the responder chain which
/// data types it accepts, then calls readSelection(from:) with the result.
final class ReceiverView: NSView, NSServicesMenuRequestor {
    // PDF first so a multi-page scan arrives as one document; JPEG/PNG cover
    // "Take Photo".
    static let acceptedTypes: Set<String> = [
        "com.adobe.pdf", "Apple PDF pasteboard type", "public.jpeg", "public.png",
    ]

    override var acceptsFirstResponder: Bool { true }

    override func validRequestor(forSendType sendType: NSPasteboard.PasteboardType?,
                                 returnType: NSPasteboard.PasteboardType?) -> Any? {
        if let returnType, ReceiverView.acceptedTypes.contains(returnType.rawValue) {
            return self
        }
        return super.validRequestor(forSendType: sendType, returnType: returnType)
    }

    func readSelection(from pboard: NSPasteboard) -> Bool {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd 'at' HH.mm.ss"
        let stamp = formatter.string(from: Date())
        var written = 0

        // Each item is read through `read`, so the same lookup also serves a
        // pasteboard that carries data without separate items.
        typealias Reader = (NSPasteboard.PasteboardType) -> Data?
        var readers: [Reader] = (pboard.pasteboardItems ?? []).map { item in { item.data(forType: $0) } }
        if readers.isEmpty { readers = [{ pboard.data(forType: $0) }] }

        for read in readers {
            var payload: (Data, String)?
            if let data = read(.pdf) {
                payload = (data, "pdf")
            } else if let data = read(NSPasteboard.PasteboardType("public.jpeg")) {
                payload = (data, "jpg")
            } else if let data = read(.png) {
                payload = (data, "png")
            } else if let data = read(.tiff),
                      let jpeg = NSBitmapImageRep(data: data)?
                        .representation(using: .jpeg, properties: [.compressionFactor: 0.9]) {
                payload = (jpeg, "jpg")
            } else if let data = read(.fileURL),
                      let url = URL(dataRepresentation: data, relativeTo: nil),
                      ["pdf", "jpg", "jpeg", "png"].contains(url.pathExtension.lowercased()),
                      let contents = try? Data(contentsOf: url) {
                payload = (contents, url.pathExtension.lowercased())
            }
            guard let (data, ext) = payload else { continue }

            written += 1
            let name = written == 1 ? "Scan \(stamp).\(ext)" : "Scan \(stamp) (\(written)).\(ext)"
            let url = URL(fileURLWithPath: outputDir).appendingPathComponent(name)
            do {
                try data.write(to: url, options: .atomic)
                emit(["event": "file", "path": url.path, "name": name])
            } catch {
                emit(["event": "error", "code": "write-failed", "message": error.localizedDescription])
            }
        }

        if written == 0 {
            let types = (pboard.types ?? []).map(\.rawValue).joined(separator: ", ")
            emit(["event": "error", "code": "no-data",
                  "message": "The iPhone sent nothing Oversight can read (types: \(types))."])
        }
        // Reply to AppKit first, then quit on the next run-loop turn.
        let done = Timer(timeInterval: 0.2, repeats: false) { _ in exit(written > 0 ? 0 : 1) }
        RunLoop.main.add(done, forMode: .common)
        return written > 0
    }
}

/// Borderless windows refuse key status by default, and the responder chain
/// AppKit consults starts at the key window.
final class KeyableWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow!
    private var view: ReceiverView!
    private let fileMenu = NSMenu(title: "File")

    func applicationDidFinishLaunching(_ notification: Notification) {
        // An invisible window under the pointer: it anchors the menu and owns
        // the responder that receives the result.
        let mouse = NSEvent.mouseLocation
        window = KeyableWindow(contentRect: NSRect(x: mouse.x, y: mouse.y, width: 2, height: 2),
                               styleMask: [.borderless], backing: .buffered, defer: false)
        window.isOpaque = false
        window.backgroundColor = .clear
        view = ReceiverView(frame: NSRect(x: 0, y: 0, width: 2, height: 2))
        window.contentView = view

        // AppKit only fills in the import item when it is part of the app's
        // main menu (a free-standing or context menu stays empty).
        let importItem = NSMenuItem(title: "Import from iPhone or iPad", action: nil, keyEquivalent: "")
        importItem.identifier = NSMenuItem.importFromDeviceIdentifier
        fileMenu.addItem(importItem)
        let mainMenu = NSMenu(title: "Main")
        let appItem = NSMenuItem(title: "Oversight", action: nil, keyEquivalent: "")
        appItem.submenu = NSMenu(title: "Oversight")
        mainMenu.addItem(appItem)
        let fileItem = NSMenuItem(title: "File", action: nil, keyEquivalent: "")
        fileItem.submenu = fileMenu
        mainMenu.addItem(fileItem)
        NSApp.mainMenu = mainMenu

        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(view)

        // Give activation a moment so the window is key before the menu opens.
        let show = Timer(timeInterval: 0.3, repeats: false) { [weak self] _ in self?.showDeviceMenu() }
        RunLoop.main.add(show, forMode: .common)
    }

    private func showDeviceMenu() {
        fileMenu.update()
        guard let deviceMenu = fileMenu.items.first?.submenu else {
            emit(["event": "error", "code": "unavailable",
                  "message": "Continuity Camera is not available on this Mac."])
            exit(1)
        }

        if listOnly {
            // Timer in common modes so it fires while the menu is tracking.
            let close = Timer(timeInterval: 1.5, repeats: false) { _ in
                for item in deviceMenu.items where !item.isSeparatorItem {
                    emit(["event": "item", "title": item.title, "enabled": item.isEnabled])
                }
                deviceMenu.cancelTracking()
            }
            RunLoop.main.add(close, forMode: .common)
        }

        let chosen = deviceMenu.popUp(positioning: nil, at: .zero, in: view)
        if listOnly { exit(0) }

        guard chosen else {
            let offersAnything = deviceMenu.items.contains { !$0.isSeparatorItem && $0.isEnabled }
            if offersAnything {
                emit(["event": "cancelled"])
                exit(0)
            }
            emit(["event": "error", "code": "no-device",
                  "message": "No iPhone or iPad was found. It must be nearby and signed in to the same "
                    + "Apple Account as this Mac, with Wi-Fi and Bluetooth turned on."])
            exit(1)
        }

        emit(["event": "waiting"])
        // If the capture is cancelled on the iPhone nothing comes back; the app
        // stops this helper when the import window closes, and this is the
        // backstop.
        let timeout = Timer(timeInterval: resultTimeoutSeconds, repeats: false) { _ in
            emit(["event": "error", "code": "timeout", "message": "No scan arrived from the iPhone."])
            exit(1)
        }
        RunLoop.main.add(timeout, forMode: .common)
    }
}

guard listOnly || !outputDir.isEmpty else {
    FileHandle.standardError.write("usage: continuity-scan <output-dir> | --list\n".data(using: .utf8)!)
    exit(64)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory) // no Dock icon
let delegate = AppDelegate()
app.delegate = delegate
app.run()
