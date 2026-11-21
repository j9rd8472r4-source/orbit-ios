import SwiftUI

// The red slab button from the desktop.
struct OrbitButton: ButtonStyle {
    var primary = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 14, weight: .heavy))
            .textCase(.uppercase)
            .padding(.horizontal, 18)
            .padding(.vertical, 13)
            .foregroundColor(primary ? .black : Color.orbitText)
            .background(primary ? Color.orbitAccent : Color.orbitPanel2)
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

// First run: connect to Orbit on the PC (desktop Settings > iPhone shows the addresses and the code).
struct PairView: View {
    @EnvironmentObject var server: Server
    @State private var host = ""
    @State private var code = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("ORBIT").font(.system(size: 36, weight: .heavy)).tracking(9).foregroundColor(Color.orbitText)
                Rectangle().fill(Color.orbitAccent).frame(width: 72, height: 5)
                Text("Connect to your PC").font(.title2.weight(.heavy)).foregroundColor(Color.orbitText)
                Text("On the PC, open Orbit › Settings › iPhone and turn on “Let the Orbit iPhone app use this PC”. Enter one of the addresses and the code it shows.")
                    .foregroundColor(Color.orbitSub)

                field("ADDRESS", placeholder: "192.168.1.20:47800", text: $host, keyboard: .URL)
                field("CODE", placeholder: "ABCDE-FGHJK", text: $code, keyboard: .asciiCapable)

                Button { Task { await connect() } } label: {
                    HStack {
                        if busy { ProgressView().tint(.black) }
                        Text(busy ? "Connecting" : "Connect")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(OrbitButton(primary: true))
                .disabled(busy || host.isEmpty || code.isEmpty)

                if let error {
                    Text(error).foregroundColor(Color.orbitAccent)
                }

                Text("Away from home? Install Tailscale on the PC and the iPhone, sign in to both, and use the PC's 100.x address. The PC must be on with Orbit open.")
                    .font(.footnote)
                    .foregroundColor(Color.orbitSub)
            }
            .padding(24)
        }
        .background(Color.orbitBg.ignoresSafeArea())
    }

    private func field(_ label: String, placeholder: String, text: Binding<String>, keyboard: UIKeyboardType) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.system(size: 11, weight: .semibold, design: .monospaced)).tracking(2).foregroundColor(Color.orbitSub)
            TextField(placeholder, text: text)
                .keyboardType(keyboard)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(.system(.body, design: .monospaced))
                .foregroundColor(Color.orbitText)
                .padding(12)
                .background(Color.orbitPanel2)
                .overlay(Rectangle().stroke(Color.orbitLine, lineWidth: 1))
        }
    }

    @MainActor
    private func connect() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await server.pair(host: host, code: code)
        } catch {
            self.error = error.localizedDescription
        }
    }
}
