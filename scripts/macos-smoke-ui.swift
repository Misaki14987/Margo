import AppKit
import ApplicationServices

func attribute(_ target: AXUIElement, _ key: String) -> AnyObject? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(target, key as CFString, &result) == .success else { return nil }
    return result
}

func fail(_ message: String) -> Never {
    fputs(message + "\n", stderr)
    exit(1)
}

func press(_ pid: pid_t, _ code: CGKeyCode, _ flags: CGEventFlags = [], _ text: String? = nil) {
    for down in [true, false] {
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
            fail("Smoke app is no longer frontmost")
        }
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else {
            fail("Unable to create keyboard event")
        }
        event.flags = flags
        if let text {
            let units = Array(text.utf16)
            event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        }
        event.post(tap: .cghidEventTap)
        usleep(12_000)
    }
}

let arguments = CommandLine.arguments
guard arguments.count >= 3, let pid = pid_t(arguments[1]) else {
    fail("Expected PID and a directory, --capture path, or --branding path")
}

func windowInfo(about: Bool = false) -> [String: Any] {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    guard let window = windows.first(where: {
        guard $0[kCGWindowOwnerPID as String] as? Int32 == pid else { return false }
        let bounds = $0[kCGWindowBounds as String] as? [String: CGFloat]
        if about, let width = bounds?["Width"], let height = bounds?["Height"] {
            return (100..<600).contains(width) && (80..<600).contains(height)
        }
        return $0[kCGWindowLayer as String] as? Int == 0
    }) else { fail("Smoke window was not found") }
    return window
}

func captureWindow(_ path: String, about: Bool = false) throws {
    guard let id = windowInfo(about: about)[kCGWindowNumber as String] as? Int else {
        fail("Smoke window has no identifier")
    }
    let capture = Process()
    capture.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    capture.arguments = ["-x", "-o", "-l", String(id), path]
    try capture.run()
    capture.waitUntilExit()
    guard capture.terminationStatus == 0 else { fail("Window capture failed") }
}

if arguments.count == 6 && arguments[2] == "--drag",
   let x = Double(arguments[3]), let y = Double(arguments[4]), let delta = Double(arguments[5]) {
    guard let bounds = windowInfo()[kCGWindowBounds as String] as? [String: CGFloat],
          let left = bounds["X"], let top = bounds["Y"] else { fail("Smoke window has no bounds") }
    NSRunningApplication(processIdentifier: pid)?.activate(options: [])
    usleep(250_000)
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
        fail("Smoke app is no longer frontmost")
    }
    func mouse(_ type: CGEventType, _ offset: Double) {
        let location = CGPoint(x: left + x + offset, y: top + y)
        guard let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: location, mouseButton: .left) else {
            fail("Unable to create mouse event")
        }
        event.post(tap: .cghidEventTap)
        usleep(35_000)
    }
    mouse(.mouseMoved, 0)
    mouse(.leftMouseDown, 0)
    for step in 1...8 { mouse(.leftMouseDragged, delta * Double(step) / 8) }
    mouse(.leftMouseUp, delta)
    exit(0)
}

let application = AXUIElementCreateApplication(pid)
if arguments.count == 4 && arguments[2] == "--capture" {
    try captureWindow(arguments[3])
    exit(0)
}

if arguments.count == 4 && arguments[2] == "--branding" {
    func children(_ element: AXUIElement) -> [AXUIElement] {
        attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []
    }

    func title(_ element: AXUIElement) -> String {
        attribute(element, kAXTitleAttribute) as? String ?? ""
    }

    func containsName(_ element: AXUIElement, depth: Int) -> Bool {
        if title(element) == "Margo" || attribute(element, kAXValueAttribute) as? String == "Margo" {
            return true
        }
        return depth > 0 && children(element).contains { containsName($0, depth: depth - 1) }
    }

    guard let running = NSRunningApplication(processIdentifier: pid), running.localizedName == "Margo" else {
        fail("Running application name is not Margo")
    }
    running.activate(options: [])
    for _ in 0..<100 {
        let windows = attribute(application, kAXWindowsAttribute) as? [AXUIElement] ?? []
        if let mainWindow = windows.first, title(mainWindow) == "Margo",
           let rawMenuBar = attribute(application, kAXMenuBarAttribute) {
            let menuBar = rawMenuBar as! AXUIElement
            let menus = children(menuBar)
            guard let appMenu = menus.first(where: { title($0) == "Margo" }) else {
                fail("Application menu title was not Margo: \(menus.map(title))")
            }
            let items = children(appMenu).flatMap(children)
            let labels = items.map(title)
            let brandedItems = items.filter { title($0).contains("Margo") }
            guard let about = brandedItems.first, brandedItems.count >= 3 else {
                fail("Expected About, Hide and Quit to use Margo: \(labels)")
            }
            guard AXUIElementPerformAction(about, kAXPressAction as CFString) == .success else {
                fail("Unable to open the About panel")
            }
            for _ in 0..<50 {
                let updated = attribute(application, kAXWindowsAttribute) as? [AXUIElement] ?? []
                if updated.contains(where: { !CFEqual($0, mainWindow) && containsName($0, depth: 4) }) {
                    try captureWindow(arguments[3], about: true)
                    print("Verified window title, application name, menu bar, \(brandedItems.map(title)), and About panel")
                    exit(0)
                }
                usleep(100_000)
            }
            fail("About panel did not display Margo")
        }
        usleep(100_000)
    }
    fail("Margo window title was not found")
}

for _ in 0..<100 {
    let windows = attribute(application, kAXWindowsAttribute) as? [AXUIElement] ?? []
    let children = windows.flatMap { attribute($0, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
    if (windows + children).contains(where: {
        ["AXSheet", "AXDialog"].contains(attribute($0, kAXRoleAttribute) as? String ?? "")
    }) {
        NSRunningApplication(processIdentifier: pid)?.activate(options: [])
        usleep(300_000)
        press(pid, 5, [.maskCommand, .maskShift])
        usleep(450_000)
        for character in arguments[2] { press(pid, 0, [], String(character)) }
        press(pid, 36)
        usleep(600_000)
        press(pid, 36)
        exit(0)
    }
    usleep(100_000)
}
fail("Native directory sheet was not found")
