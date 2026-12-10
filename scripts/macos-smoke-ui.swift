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
guard arguments.count >= 3, let pid = pid_t(arguments[1]) else { fail("Expected PID and a directory or --capture path") }

if arguments.count == 4 && arguments[2] == "--capture" {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    guard let window = windows.first(where: {
        $0[kCGWindowOwnerPID as String] as? Int32 == pid && $0[kCGWindowLayer as String] as? Int == 0
    }), let id = window[kCGWindowNumber as String] as? Int else { fail("Smoke window was not found") }
    let capture = Process()
    capture.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    capture.arguments = ["-x", "-o", "-l", String(id), arguments[3]]
    try capture.run()
    capture.waitUntilExit()
    exit(capture.terminationStatus)
}

let application = AXUIElementCreateApplication(pid)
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
