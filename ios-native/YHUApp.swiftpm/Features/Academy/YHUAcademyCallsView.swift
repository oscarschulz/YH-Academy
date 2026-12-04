import AVFoundation
import CoreMedia
import SwiftUI
import WebRTC

private struct YHUCallRoom: Identifiable {
    let id: String
    let path: String
    let title: String
    let hostID: String
    let hostName: String

    init?(_ row: [String: Any], video: Bool) {
        let value = YHUDash.text(row, "id", "room_id", "roomId")
        guard !value.isEmpty, value != ".", value != "..",
              let encoded = value.addingPercentEncoding(withAllowedCharacters:
                CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")),
              YHUDash.text(row, "room_type", "roomType").lowercased() == (video ? "video" : "voice"),
              !["ended", "closed", "archived"].contains(YHUDash.text(row, "status").lowercased()) else { return nil }
        let owner = YHUDash.text(row, "host_user_id", "hostUserId")
        guard !owner.isEmpty else { return nil }
        id = value
        path = "/api/realtime/live-rooms/" + encoded
        title = YHUDash.text(row, "title")
        hostID = owner
        hostName = YHUDash.text(row, "host_user_name", "hostUserName")
    }
}

private final class YHUCallRTCDelegate: NSObject, RTCPeerConnectionDelegate {
    var ice: ((RTCIceCandidate) -> Void)?
    var connection: ((RTCIceConnectionState) -> Void)?
    var video: ((RTCVideoTrack) -> Void)?

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {
        if let track = stream.videoTracks.first { video?(track) }
    }
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {
        connection?(newState)
    }
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) { ice?(candidate) }
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd rtpReceiver: RTCRtpReceiver, streams mediaStreams: [RTCMediaStream]) {
        if let track = rtpReceiver.track as? RTCVideoTrack { video?(track) }
    }
}

@MainActor
private final class YHUAcademyCallSession: ObservableObject {
    struct Tile: Identifiable {
        let id: String
        let name: String
        let track: RTCVideoTrack
    }
    private final class Peer {
        let connection: RTCPeerConnection
        let delegate: YHUCallRTCDelegate
        let user: String
        let name: String
        var queued: [RTCIceCandidate] = []
        var connected = false

        init(connection: RTCPeerConnection, delegate: YHUCallRTCDelegate, user: String, name: String) {
            self.connection = connection
            self.delegate = delegate
            self.user = user
            self.name = name
        }
    }

    @Published private(set) var rooms: [YHUCallRoom] = []
    @Published private(set) var room: YHUCallRoom?
    @Published private(set) var host = false
    @Published private(set) var message = ""
    @Published private(set) var error = ""
    @Published private(set) var busy = false
    @Published private(set) var refreshing = false
    @Published private(set) var admitted = false
    @Published private(set) var muted = true
    @Published private(set) var cameraBusy = false
    @Published private(set) var preview: RTCVideoTrack?
    @Published private(set) var tiles: [Tile] = []

    let video: Bool
    private let socket = YHUMessageSocket()
    private lazy var factory = RTCPeerConnectionFactory(
        encoderFactory: RTCDefaultVideoEncoderFactory(),
        decoderFactory: RTCDefaultVideoDecoderFactory()
    )
    private var audioTrack: RTCAudioTrack?
    private var videoTrack: RTCVideoTrack?
    private var capturer: RTCCameraVideoCapturer?
    private var peers: [String: Peer] = [:]
    private var localSocketID = ""
    private var credential: String?
    private var generation = 0
    private var mediaEpoch = 0
    private var joining = false
    private var joinTimeout: Task<Void, Never>?

    init(video: Bool) { self.video = video }

    func reload() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        do {
            let reply = try await YHUAPI.requestObject("/api/realtime/live-rooms")
            guard let list = reply["rooms"] as? [[String: Any]] else { throw URLError(.cannotParseResponse) }
            var seen = Set<String>()
            rooms = list.compactMap { row in
                guard let value = YHUCallRoom(row, video: video), seen.insert(value.id).inserted else { return nil }
                return value
            }
            if room == nil { error = YHUDash.text(reply, "warning") }
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
    }

    func enter(_ existing: YHUCallRoom?, title: String, identities: [String], displayName: String) async {
        guard !busy, room == nil else { return }
        busy = true
        error = ""
        message = "Connecting to room…"
        generation += 1
        let current = generation
        defer { if generation == current { busy = false } }
        var candidate = existing
        let creating = existing == nil
        var joined = false
        do {
            guard let token = try YHUKeychain.read(), !token.isEmpty else { throw URLError(.userAuthenticationRequired) }
            credential = token
            if candidate == nil {
                let reply = try await YHUAPI.requestObject("/api/realtime/live-rooms", method: "POST",
                    json: ["roomType": video ? "video" : "voice", "title": title, "topic": ""], expectedToken: token)
                candidate = (reply["room"] as? [String: Any]).flatMap { YHUCallRoom($0, video: video) }
            }
            guard let chosen = candidate else { throw URLError(.cannotParseResponse) }
            guard current == generation, !Task.isCancelled else { throw CancellationError() }
            let reply = try await YHUAPI.requestObject(chosen.path + "/join", method: "POST", expectedToken: token)
            joined = true
            guard let raw = reply["room"] as? [String: Any], let confirmed = YHUCallRoom(raw, video: video),
                  confirmed.id == chosen.id else { throw URLError(.cannotParseResponse) }
            guard current == generation, !Task.isCancelled else { throw CancellationError() }
            room = confirmed
            host = creating || identities.contains(confirmed.hostID)
            let audio = factory.audioTrack(withTrackId: "yhu-audio")
            audio.isEnabled = false
            audioTrack = audio
            muted = true
            if video {
                let source = factory.videoSource()
                source.adaptOutputFormat(toWidth: 960, height: 540, fps: 24)
                let track = factory.videoTrack(with: source, trackId: "yhu-camera")
                track.isEnabled = false
                videoTrack = track
                capturer = RTCCameraVideoCapturer(delegate: source)
            }
            connectSignaling(confirmed, token: token, displayName: displayName, current: current)
        } catch {
            let token = credential
            if let candidate, let token, joined || creating {
                _ = try? await YHUAPI.requestObject(candidate.path + (creating ? "/end" : "/leave"),
                    method: "POST", expectedToken: token)
            }
            if current == generation {
                clear()
                self.error = error.localizedDescription
            }
        }
    }

    private func connectSignaling(_ active: YHUCallRoom, token: String, displayName: String, current: Int) {
        socket.onReady = { [weak self] ready in
            guard let self, self.generation == current else { return }
            if ready {
                Task { await self.admit(active, displayName: displayName, current: current) }
            } else {
                self.admitted = false
                self.pauseMedia()
                self.localSocketID = ""
                self.closePeers()
                self.message = "Connecting to room…"
            }
        }
        socket.onEvent = { [weak self] event, payload in
            guard let self, self.generation == current else { return }
            if event == "socketAuthError" {
                Task { await self.failed("The call connection could not be authenticated.") }
                return
            }
            guard self.room?.id == active.id, payload["roomId"] as? String == active.id else { return }
            self.receive(event, payload: payload, current: current)
        }
        socket.start(token)
        joinTimeout = Task { [weak self] in
            do { try await Task.sleep(nanoseconds: 18_000_000_000) } catch { return }
            guard let self, self.generation == current, !self.admitted else { return }
            await self.failed("Could not connect to the call. Please try again.")
        }
    }

    private func admit(_ active: YHUCallRoom, displayName: String, current: Int) async {
        guard !joining, !admitted else { return }
        joining = true
        defer { if generation == current { joining = false } }
        do {
            let reply = try await socket.sendWithAck("academyVoice:join", ["roomId": active.id, "displayName": displayName])
            guard generation == current, room?.id == active.id else { return }
            guard reply["roomId"] as? String == active.id, let own = reply["socketId"] as? String,
                  !own.isEmpty, let list = reply["peers"] as? [[String: Any]] else { throw URLError(.cannotParseResponse) }
            localSocketID = own
            admitted = true
            joinTimeout?.cancel()
            for row in list {
                let id = YHUDash.text(row, "socketId")
                if let peer = peerFor(id, user: YHUDash.text(row, "userId"), name: YHUDash.text(row, "displayName")) {
                    negotiate(peer, id: id, offering: true)
                }
            }
            updateState()
        } catch {
            if generation == current { await failed(error.localizedDescription) }
        }
    }

    private func receive(_ event: String, payload: [String: Any], current: Int) {
        if event == "academyVoice:roomEnded" {
            clear()
            message = "This room has ended."
            Task { await reload() }
            return
        }
        guard admitted else { return }
        let id = YHUDash.text(payload, "fromSocketId", "socketId")
        guard !id.isEmpty, id != localSocketID else { return }
        switch event {
        case "academyVoice:peerJoined":
            // The newly admitted peer sends its offer to current peers.
            _ = peerFor(id, user: YHUDash.text(payload, "userId"), name: YHUDash.text(payload, "displayName"))
        case "academyVoice:peerLeft":
            peers.removeValue(forKey: id)?.connection.close()
            tiles.removeAll { $0.id == id }
        case "academyVoice:offer", "academyVoice:answer":
            let offering = event == "academyVoice:offer"
            let label = offering ? "offer" : "answer"
            guard let description = payload[label] as? [String: Any], description["type"] as? String == label,
                  let sdp = description["sdp"] as? String, !sdp.isEmpty,
                  let peer = peerFor(id, user: YHUDash.text(payload, "fromUserId"), name: YHUDash.text(payload, "fromDisplayName")) else { return }
            let incoming = RTCSessionDescription(type: offering ? .offer : .answer, sdp: sdp)
            peer.connection.setRemoteDescription(incoming) { [weak self, weak peer] error in
                Task { @MainActor in
                    guard let self, let peer, self.generation == current, self.peers[id] === peer else { return }
                    guard error == nil else { self.error = "Could not connect media to this participant."; return }
                    for candidate in peer.queued { peer.connection.add(candidate) }
                    peer.queued.removeAll()
                    if offering { self.negotiate(peer, id: id, offering: false) }
                }
            }
        case "academyVoice:ice":
            guard let peer = peers[id], let c = payload["candidate"] as? [String: Any],
                  let line = c["candidate"] as? String, !line.isEmpty,
                  let index = c["sdpMLineIndex"] as? Int32, index >= 0 else { return }
            let ice = RTCIceCandidate(sdp: line, sdpMLineIndex: index, sdpMid: c["sdpMid"] as? String)
            if peer.connection.remoteDescription != nil { peer.connection.add(ice) }
            else if peer.queued.count < 128 { peer.queued.append(ice) }
        default: break
        }
        updateState()
    }

    private func peerFor(_ id: String, user: String, name: String) -> Peer? {
        guard !id.isEmpty, id != localSocketID, admitted else { return nil }
        if let peer = peers[id] { return peer }
        guard !user.isEmpty, peers.count < 20 else { return nil }
        let cfg = RTCConfiguration()
        cfg.sdpSemantics = .unifiedPlan
        cfg.iceServers = [RTCIceServer(urlStrings: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"])]
        let delegate = YHUCallRTCDelegate()
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        guard let pc = factory.peerConnection(with: cfg, constraints: constraints, delegate: delegate) else { return nil }
        if let audioTrack { _ = pc.add(audioTrack, streamIds: ["yhu"]) }
        if let videoTrack { _ = pc.add(videoTrack, streamIds: ["yhu"]) }
        let peer = Peer(connection: pc, delegate: delegate, user: user, name: name.isEmpty ? "YHU member" : name)
        peers[id] = peer
        let current = generation
        delegate.ice = { [weak self, weak peer] candidate in
            Task { @MainActor in
                guard let self, let peer, self.generation == current, self.peers[id] === peer else { return }
                self.send("ice", to: id, value: ["candidate": candidate.sdp, "sdpMLineIndex": Int(candidate.sdpMLineIndex),
                    "sdpMid": (candidate.sdpMid as Any?) ?? NSNull()])
            }
        }
        delegate.connection = { [weak self, weak peer] state in
            Task { @MainActor in
                guard let self, let peer, self.generation == current, self.peers[id] === peer else { return }
                peer.connected = state == .connected || state == .completed
                self.updateState()
            }
        }
        delegate.video = { [weak self, weak peer] track in
            Task { @MainActor in
                guard let self, let peer, self.generation == current, self.peers[id] === peer else { return }
                self.tiles.removeAll { $0.id == id }
                self.tiles.append(Tile(id: id, name: peer.name, track: track))
            }
        }
        return peer
    }

    private func negotiate(_ peer: Peer, id: String, offering: Bool) {
        let current = generation
        let label = offering ? "offer" : "answer"
        let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        let complete: (RTCSessionDescription?, Error?) -> Void = { [weak self, weak peer] desc, error in
            Task { @MainActor in
                guard let self, let peer, self.generation == current, self.peers[id] === peer,
                      let desc, error == nil else { return }
                peer.connection.setLocalDescription(desc) { [weak self, weak peer] error in
                    Task { @MainActor in
                        guard let self, let peer, self.generation == current, self.peers[id] === peer, error == nil else { return }
                        self.send(label, to: id, value: ["type": label, "sdp": desc.sdp])
                    }
                }
            }
        }
        if offering { peer.connection.offer(for: constraints, completionHandler: complete) }
        else { peer.connection.answer(for: constraints, completionHandler: complete) }
    }

    private func send(_ kind: String, to id: String, value: [String: Any]) {
        guard admitted, let room else { return }
        socket.emit("academyVoice:" + kind, ["roomId": room.id, "targetSocketId": id,
            (kind == "ice" ? "candidate" : kind): value])
    }

    private func updateState() {
        guard admitted, let room else { return }
        if host {
            message = peers.values.contains(where: \.connected) ? "Live" : "Hosting · waiting for participants"
        } else {
            let hostPeers = peers.values.filter { $0.user == room.hostID }
            message = hostPeers.isEmpty ? "Waiting for host" :
                (hostPeers.contains(where: \.connected) ? "Live" : "Connecting to host…")
        }
    }

    func toggleMic() async {
        guard admitted, audioTrack != nil else { return }
        if !muted { setMuted(true); return }
        let current = generation, epoch = mediaEpoch
        let allowed = await AVCaptureDevice.requestAccess(for: .audio)
        guard generation == current, mediaEpoch == epoch, admitted else { return }
        guard allowed else { error = "Allow microphone access in Settings to speak."; return }
        error = ""
        setMuted(false)
    }

    private func setMuted(_ value: Bool) {
        muted = value
        audioTrack?.isEnabled = !value
        if admitted, let room { socket.emit("academyVoice:mute", ["roomId": room.id, "muted": value]) }
    }

    func toggleCamera() async {
        guard video, admitted, !cameraBusy, let capturer, let videoTrack else { return }
        if preview != nil { stopCamera(); return }
        cameraBusy = true
        let current = generation, epoch = mediaEpoch
        defer { if current == generation { cameraBusy = false } }
        let allowed = await AVCaptureDevice.requestAccess(for: .video)
        guard generation == current, mediaEpoch == epoch else { return }
        guard allowed else { error = "Allow camera access in Settings to share video."; return }
        let devices = RTCCameraVideoCapturer.captureDevices()
        guard let device = devices.first(where: { $0.position == .front }) ?? devices.first,
              let format = RTCCameraVideoCapturer.supportedFormats(for: device)
                .filter({ f in
                    let size = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
                    return size.width <= 1280 && f.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= 24 && $0.maxFrameRate >= 24 }
                }).max(by: { left, right in
                    CMVideoFormatDescriptionGetDimensions(left.formatDescription).width <
                        CMVideoFormatDescriptionGetDimensions(right.formatDescription).width
                }) else { error = "No compatible camera is available."; return }
        let started: Bool = await withCheckedContinuation { reply in
            capturer.startCapture(with: device, format: format, fps: 24) { error in
                reply.resume(returning: error == nil)
            }
        }
        guard generation == current, mediaEpoch == epoch else { await capturer.stopCapture(); return }
        guard started else { error = "The camera could not start."; return }
        error = ""
        videoTrack.isEnabled = true
        preview = videoTrack
    }

    private func stopCamera() {
        videoTrack?.isEnabled = false
        capturer?.stopCapture()
        preview = nil
    }

    func pauseMedia() {
        mediaEpoch += 1
        setMuted(true)
        stopCamera()
    }

    func leave(end: Bool) async {
        let target = room, token = credential, canEnd = host && end
        clear()
        if let target, let token {
            do {
                _ = try await YHUAPI.requestObject(target.path + (canEnd ? "/end" : "/leave"),
                    method: "POST", expectedToken: token)
                message = canEnd ? "Room ended." : ""
            } catch {
                self.error = canEnd ? "Disconnected. The server did not confirm that the room ended." : error.localizedDescription
            }
        }
        await reload()
    }

    private func failed(_ reason: String) async {
        let end = host
        await leave(end: end)
        error = reason
    }

    private func closePeers() {
        let closing = Array(peers.values)
        peers = [:]
        for peer in closing { peer.connection.close() }
        tiles = []
    }

    private func clear() {
        generation += 1
        joining = false
        busy = false
        cameraBusy = false
        joinTimeout?.cancel()
        pauseMedia()
        socket.onEvent = nil
        socket.onReady = nil
        socket.stop()
        closePeers()
        room = nil
        admitted = false
        host = false
        credential = nil
        localSocketID = ""
        capturer = nil
        videoTrack = nil
        audioTrack = nil
        message = ""
    }
}

private struct YHUCallVideoRenderer: UIViewRepresentable {
    let track: RTCVideoTrack
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> RTCMTLVideoView {
        let view = RTCMTLVideoView(frame: .zero)
        view.videoContentMode = .scaleAspectFit
        return view
    }
    func updateUIView(_ view: RTCMTLVideoView, context: Context) {
        guard context.coordinator.track !== track else { return }
        context.coordinator.track?.remove(view)
        track.add(view)
        context.coordinator.track = track
    }
    static func dismantleUIView(_ view: RTCMTLVideoView, coordinator: Coordinator) {
        coordinator.track?.remove(view)
        coordinator.track = nil
    }
    final class Coordinator { var track: RTCVideoTrack? }
}

@MainActor
struct YHUAcademyCallsView: View {
    @EnvironmentObject private var session: YHUSession
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var call: YHUAcademyCallSession
    @State private var title = ""
    @State private var confirmingEnd = false

    init(video: Bool) { _call = StateObject(wrappedValue: YHUAcademyCallSession(video: video)) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if !call.error.isEmpty { Text(call.error).foregroundColor(.orange) }
                if !call.message.isEmpty { Text(call.message).accessibilityAddTraits(.updatesFrequently) }
                if let room = call.room {
                    activeRoom(room)
                } else {
                    directory
                }
            }
            .frame(maxWidth: 800)
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(16)
        }
        .background(YHUTheme.background.ignoresSafeArea())
        .navigationTitle(call.video ? "Video Rooms" : "Voice Rooms")
        .navigationBarTitleDisplayMode(.inline)
        .task { await call.reload() }
        .refreshable { if call.room == nil { await call.reload() } }
        .onDisappear { Task { await call.leave(end: false) } }
        .onChange(of: scenePhase) { phase in if phase == .background { call.pauseMedia() } }
        .confirmationDialog("End this room for everyone?", isPresented: $confirmingEnd, titleVisibility: .visible) {
            Button("End Room", role: .destructive) { Task { await call.leave(end: true) } }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var directory: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 12) {
                Text("Host a Room").font(.headline)
                TextField("Room title", text: $title)
                    .textFieldStyle(.roundedBorder)
                Button("Start Room") { Task { await enter(nil) } }
                    .buttonStyle(.borderedProminent)
                    .disabled(call.busy || cleanTitle.isEmpty || cleanTitle.utf16.count > 120)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(YHUDash.panel, in: RoundedRectangle(cornerRadius: 12))
            .yhuCardLining(cornerRadius: 12)
            Divider()
            Text("Available Rooms").font(.headline)
            if call.refreshing || call.busy { ProgressView() }
            if !call.refreshing && call.rooms.isEmpty { Text("No rooms available.").foregroundColor(.secondary) }
            ForEach(call.rooms) { room in
                VStack(alignment: .leading, spacing: 6) {
                    Text(room.title.isEmpty ? "Academy room" : room.title).font(.headline)
                    if !room.hostName.isEmpty { Text("Host: \(room.hostName)").foregroundColor(.secondary) }
                    Button("Join Room") { Task { await enter(room) } }
                        .buttonStyle(.bordered).disabled(call.busy)
                }
            }
            Button("Refresh Rooms") { Task { await call.reload() } }.disabled(call.refreshing || call.busy)
        }
    }

    private func activeRoom(_ room: YHUCallRoom) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(room.title.isEmpty ? "Academy room" : room.title).font(.title2.bold())
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    Button(call.muted ? "Unmute" : "Mute") { Task { await call.toggleMic() } }
                        .disabled(!call.admitted)
                    if call.video {
                        Button(call.preview == nil ? "Camera On" : "Camera Off") { Task { await call.toggleCamera() } }
                            .disabled(!call.admitted || call.cameraBusy)
                    }
                    Button("Leave Room") { Task { await call.leave(end: false) } }
                    if call.host {
                        Button("End Room", role: .destructive) { confirmingEnd = true }
                    }
                }.buttonStyle(.bordered)
            }
            if call.video {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                    if let preview = call.preview { tile(preview, label: "You") }
                    ForEach(call.tiles) { peer in tile(peer.track, label: peer.name) }
                }
            }
        }
    }

    private func tile(_ track: RTCVideoTrack, label: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Color.black.aspectRatio(16 / 9, contentMode: .fit)
                .overlay(YHUCallVideoRenderer(track: track))
                .clipShape(RoundedRectangle(cornerRadius: 12))
            Text(label).font(.caption).lineLimit(1)
        }
    }

    private var cleanTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func enter(_ room: YHUCallRoom?) async {
        guard case .signedIn(let user) = session.state else { return }
        await call.enter(room, title: cleanTitle, identities: [user.id, user.uid].compactMap { $0 },
            displayName: user.fullName ?? user.username ?? "YHU member")
    }
}

