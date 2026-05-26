import { supabase } from './supabase.js'
import { isDemoUser } from './auth.js'

let localStream      = null
let peers            = {}
let myUserId         = null
let myDisplayName    = null
let classroomId      = null
let signalingChannel = null
let isMicOn          = true
let isCamOn          = true
let inMeeting        = false
let activeMeetingId  = null

const ICE_SERVERS = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' }
    ]
}

// ─── Init ──────────────────────────────────────────────

export async function initMeeting() {
    let classroom = JSON.parse(localStorage.getItem('currentClassroom'))
    if (!classroom) return
    classroomId = classroom.id

    if (isDemoUser()) {
        myUserId      = 'demo-' + Math.random().toString(36).substr(2, 6)
        myDisplayName = 'Demo User'
    } else {
        try {
            let { data: { user } } = await supabase.auth.getUser()
            myUserId      = user.id
            myDisplayName = user.user_metadata?.full_name
                         || user.user_metadata?.name
                         || user.email?.split('@')[0]
                         || 'Student'
        } catch (e) {
            myUserId      = 'user-' + Math.random().toString(36).substr(2, 6)
            myDisplayName = 'Student'
        }
    }

    renderHome()
}

// ─── UI: Home (Create / Join choice) ───────────────────

async function renderHome() {
    const tab = document.getElementById('meetingTab')
    if (!tab) return

    const activeMeeting = await getActiveMeeting()

    tab.innerHTML = `
        <div class="meeting-home">

            <div class="meeting-home-top">
                <div class="meeting-home-icon">🎥</div>
                <h3>Classroom Meeting</h3>
                <p class="meeting-home-sub">Host or join a live video call directly inside StudyRoom+</p>
            </div>

            <div class="meeting-options">

                <!-- CREATE -->
                <div class="meeting-option-card" id="createCard">
                    <div class="moc-icon">🚀</div>
                    <div class="moc-body">
                        <h4>Create Meeting</h4>
                        <p>Start a new meeting room. Your classmates will be able to see and join it.</p>
                    </div>
                    <button class="btn moc-btn" onclick="window.goToCreate()">Create</button>
                </div>

                <!-- JOIN -->
                <div class="meeting-option-card ${activeMeeting ? 'moc-active' : 'moc-disabled'}" id="joinCard">
                    <div class="moc-icon">${activeMeeting ? '📡' : '🔒'}</div>
                    <div class="moc-body">
                        <h4>Join Meeting</h4>
                        <p>${activeMeeting
                            ? `<span class="moc-live-dot"></span> A meeting is live — hosted by <strong>${activeMeeting.host_name}</strong>`
                            : 'No active meeting right now. Ask your host to start one.'
                        }</p>
                    </div>
                    <button class="btn moc-btn ${activeMeeting ? '' : 'moc-btn-disabled'}"
                        ${activeMeeting ? `onclick="window.goToJoin('${activeMeeting.id}')"` : 'disabled'}>
                        Join
                    </button>
                </div>

            </div>
        </div>
    `
}

// ─── UI: Pre-join lobby ─────────────────────────────────

async function renderLobby(meetingId, isHost) {
    const tab = document.getElementById('meetingTab')
    if (!tab) return

    tab.innerHTML = `
        <div class="meeting-lobby">
            <button class="meet-back-btn" onclick="window.backToHome()">← Back</button>
            <div class="meeting-lobby-icon">${isHost ? '🚀' : '📡'}</div>
            <h3>${isHost ? 'Your Meeting is Ready' : 'Join Meeting'}</h3>
            <p class="meeting-lobby-sub">${isHost
                ? 'Click start when you\'re ready. Classmates can join once you begin.'
                : 'Preview your camera then join the live meeting.'
            }</p>
            <div class="meeting-preview-wrap">
                <video id="previewVideo" autoplay muted playsinline class="meeting-preview-video"></video>
                <div class="meeting-no-cam" id="noCamMsg" style="display:none">📷 No camera</div>
                <div class="meeting-preview-label">You — ${myDisplayName}</div>
            </div>
            <div class="meeting-controls-pre">
                <button class="meet-ctrl-btn" id="previewMicBtn" onclick="window.togglePreviewMic()">🎤 Mic On</button>
                <button class="meet-ctrl-btn" id="previewCamBtn" onclick="window.togglePreviewCam()">📷 Cam On</button>
            </div>
            <button class="btn meeting-join-btn" onclick="window.startCall('${meetingId}', ${isHost})">
                ${isHost ? '🚀 Start Meeting' : '📡 Join Now'}
            </button>
        </div>
    `
    startPreview()
}

async function startPreview() {
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        const preview = document.getElementById('previewVideo')
        if (preview) preview.srcObject = localStream
    } catch (e) {
        try { localStream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
        catch (e2) { localStream = null }
        const msg = document.getElementById('noCamMsg')
        if (msg) msg.style.display = 'flex'
    }
}

// ─── UI: Meeting Room ───────────────────────────────────

function renderMeetingRoom() {
    const tab = document.getElementById('meetingTab')
    if (!tab) return
    tab.innerHTML = `
        <div class="meeting-room">
            <div class="meeting-room-header">
                <span class="meeting-live-badge">🔴 LIVE</span>
                <span class="meeting-participant-count" id="participantCount">1 participant</span>
                <button class="btn btn-outline meeting-leave-btn" onclick="window.leaveMeeting()">Leave</button>
            </div>
            <div class="meeting-grid" id="meetingGrid"></div>
            <div class="meeting-controls">
                <button class="meet-ctrl-btn" id="micBtn" onclick="window.toggleMic()">🎤 Mute</button>
                <button class="meet-ctrl-btn" id="camBtn" onclick="window.toggleCam()">📷 Stop Video</button>
                <button class="meet-ctrl-btn meet-ctrl-red" onclick="window.leaveMeeting()">📴 End</button>
            </div>
        </div>
    `
    addLocalTile()
}

function addLocalTile() {
    const grid = document.getElementById('meetingGrid')
    if (!grid) return
    document.getElementById('tile-local')?.remove()
    const tile = document.createElement('div')
    tile.className = 'meeting-tile'
    tile.id = 'tile-local'
    tile.innerHTML = `
        <video autoplay muted playsinline></video>
        <div class="meeting-tile-label">You (${myDisplayName})</div>
    `
    if (localStream) tile.querySelector('video').srcObject = localStream
    grid.prepend(tile)
    updateCount()
}

function addRemoteTile(peerId, stream, name) {
    const grid = document.getElementById('meetingGrid')
    if (!grid) return
    let tile = document.getElementById('tile-' + peerId)
    if (tile) { tile.querySelector('video').srcObject = stream; return }
    tile = document.createElement('div')
    tile.className = 'meeting-tile'
    tile.id = 'tile-' + peerId
    tile.innerHTML = `
        <video autoplay playsinline></video>
        <div class="meeting-tile-label">${name || 'Classmate'}</div>
    `
    tile.querySelector('video').srcObject = stream
    grid.appendChild(tile)
    updateCount()
}

function removeTile(peerId) {
    document.getElementById('tile-' + peerId)?.remove()
    updateCount()
}

function updateCount() {
    const el = document.getElementById('participantCount')
    const n  = document.querySelectorAll('.meeting-tile').length
    if (el) el.textContent = n + (n === 1 ? ' participant' : ' participants')
}

// ─── Supabase Meeting Record ────────────────────────────

// ✅ FIX: removed .single() which caused 406 when no rows found
async function getActiveMeeting() {
    try {
        const { data, error } = await supabase
            .from('meetings')
            .select('*')
            .eq('classroom_id', classroomId)
            .eq('status', 'active')
            .order('created_at', { ascending: false })
            .limit(1)
        if (error || !data || data.length === 0) return null
        return data[0]
    } catch (e) {
        return null
    }
}

async function createMeetingRecord() {
    const id = Math.random().toString(36).substr(2, 8).toUpperCase()
    const { data, error } = await supabase
        .from('meetings')
        .insert([{
            id,
            classroom_id: classroomId,
            host_id:      myUserId,
            host_name:    myDisplayName,
            status:       'active'
        }])
        .select()
        .single()
    if (error) { console.error('createMeetingRecord:', error); return null }
    return data
}

async function endMeetingRecord(meetingId) {
    await supabase
        .from('meetings')
        .update({ status: 'ended' })
        .eq('id', meetingId)
}

// ─── Navigation Actions ─────────────────────────────────

window.backToHome = function () {
    if (localStream) {
        localStream.getTracks().forEach(t => t.stop())
        localStream = null
    }
    renderHome()
}

window.goToCreate = async function () {
    const meeting = await createMeetingRecord()
    if (!meeting) {
        alert('Could not create meeting. Make sure the meetings table exists in Supabase.')
        return
    }
    activeMeetingId = meeting.id
    renderLobby(meeting.id, true)
}

window.goToJoin = async function (meetingId) {
    activeMeetingId = meetingId
    renderLobby(meetingId, false)
}

// ─── Start Call ─────────────────────────────────────────

window.startCall = async function (meetingId, isHost) {
    if (inMeeting) return
    inMeeting = true

    if (!localStream) {
        try { localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }) }
        catch (e) {
            try { localStream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
            catch (e2) { localStream = null }
        }
    }

    renderMeetingRoom()
    await setupSignaling(meetingId)

    await publish({ type: 'join', from: myUserId, name: myDisplayName })
    await publish({ type: 'ping', from: myUserId, name: myDisplayName })
}

window.leaveMeeting = async function () {
    await publish({ type: 'leave', from: myUserId })
    if (activeMeetingId) {
        const meeting = await getActiveMeeting()
        if (meeting && meeting.host_id === myUserId) {
            await endMeetingRecord(activeMeetingId)
        }
    }
    cleanup()
    renderHome()
}

function cleanup() {
    inMeeting       = false
    activeMeetingId = null
    if (signalingChannel) {
        supabase.removeChannel(signalingChannel)
        signalingChannel = null
    }
    Object.values(peers).forEach(p => { try { p.pc.close() } catch(e){} })
    peers = {}
    if (localStream) {
        localStream.getTracks().forEach(t => t.stop())
        localStream = null
    }
}

// ─── Signaling via Supabase Realtime ───────────────────

async function setupSignaling(meetingId) {
    const channelName = `meeting-${meetingId}`
    signalingChannel = supabase.channel(channelName, {
        config: { broadcast: { self: false, ack: false } }
    })
    signalingChannel
        .on('broadcast', { event: 'signal' }, ({ payload }) => handleSignal(payload))
        .subscribe((status) => console.log('[Meeting] channel:', status))
    await new Promise(resolve => setTimeout(resolve, 800))
}

async function publish(msg) {
    if (!signalingChannel) return
    try {
        await signalingChannel.send({ type: 'broadcast', event: 'signal', payload: msg })
    } catch (e) { console.warn('[Meeting] publish error:', e) }
}

// ─── WebRTC Signal Handler ──────────────────────────────

async function handleSignal(msg) {
    if (!msg || msg.from === myUserId) return
    console.log('[Meeting] signal:', msg.type, 'from:', msg.from)

    if (msg.type === 'join') {
        if (inMeeting) await createOffer(msg.from, msg.name)
    }
    else if (msg.type === 'ping') {
        if (inMeeting) await publish({ type: 'pong', from: myUserId, name: myDisplayName, to: msg.from })
    }
    else if (msg.type === 'pong' && msg.to === myUserId) {
        if (!peers[msg.from]) await createOffer(msg.from, msg.name)
    }
    else if (msg.type === 'offer' && msg.to === myUserId) {
        await handleOffer(msg)
    }
    else if (msg.type === 'answer' && msg.to === myUserId) {
        const peer = peers[msg.from]
        if (peer) {
            try {
                await peer.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp))
                for (const c of peer.iceCandidateQueue || []) {
                    await peer.pc.addIceCandidate(new RTCIceCandidate(c))
                }
                peer.iceCandidateQueue = []
            } catch (e) { console.warn('[Meeting] answer error:', e) }
        }
    }
    else if (msg.type === 'ice' && msg.to === myUserId) {
        const peer = peers[msg.from]
        if (!peer) return
        if (peer.pc.remoteDescription) {
            try { await peer.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)) } catch (e) {}
        } else {
            peer.iceCandidateQueue = peer.iceCandidateQueue || []
            peer.iceCandidateQueue.push(msg.candidate)
        }
    }
    else if (msg.type === 'leave') {
        if (peers[msg.from]) { try { peers[msg.from].pc.close() } catch(e){} delete peers[msg.from] }
        removeTile(msg.from)
    }
}

// ─── Peer Connection Helpers ────────────────────────────

function makePeerConnection(peerId, peerName) {
    if (peers[peerId]) return peers[peerId].pc
    const pc = new RTCPeerConnection(ICE_SERVERS)
    peers[peerId] = { pc, name: peerName, iceCandidateQueue: [] }

    if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream))

    pc.ontrack = (e) => {
        console.log('[Meeting] remote track from', peerId)
        addRemoteTile(peerId, e.streams[0], peerName)
    }
    pc.onicecandidate = (e) => {
        if (e.candidate) publish({ type: 'ice', from: myUserId, to: peerId, candidate: e.candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
        console.log('[Meeting] peer', peerId, pc.connectionState)
        if (['disconnected','failed','closed'].includes(pc.connectionState)) {
            removeTile(peerId); delete peers[peerId]
        }
    }
    return pc
}

async function createOffer(peerId, peerName) {
    const pc = makePeerConnection(peerId, peerName)
    try {
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        await publish({ type: 'offer', from: myUserId, name: myDisplayName, to: peerId, sdp: pc.localDescription })
    } catch (e) { console.warn('[Meeting] createOffer error:', e) }
}

async function handleOffer(msg) {
    const pc = makePeerConnection(msg.from, msg.name)
    try {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp))
        for (const c of peers[msg.from].iceCandidateQueue || []) {
            await pc.addIceCandidate(new RTCIceCandidate(c))
        }
        peers[msg.from].iceCandidateQueue = []
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        await publish({ type: 'answer', from: myUserId, to: msg.from, sdp: pc.localDescription })
    } catch (e) { console.warn('[Meeting] handleOffer error:', e) }
}

// ─── Controls ───────────────────────────────────────────

window.toggleMic = function () {
    isMicOn = !isMicOn
    localStream?.getAudioTracks().forEach(t => t.enabled = isMicOn)
    const btn = document.getElementById('micBtn')
    if (btn) { btn.textContent = isMicOn ? '🎤 Mute' : '🔇 Unmuted'; btn.className = 'meet-ctrl-btn' + (isMicOn ? '' : ' meet-ctrl-off') }
}

window.toggleCam = function () {
    isCamOn = !isCamOn
    localStream?.getVideoTracks().forEach(t => t.enabled = isCamOn)
    const btn = document.getElementById('camBtn')
    if (btn) { btn.textContent = isCamOn ? '📷 Stop Video' : '📵 Start Video'; btn.className = 'meet-ctrl-btn' + (isCamOn ? '' : ' meet-ctrl-off') }
    const v = document.querySelector('#tile-local video')
    if (v) v.style.opacity = isCamOn ? '1' : '0.3'
}

window.togglePreviewMic = function () {
    isMicOn = !isMicOn
    localStream?.getAudioTracks().forEach(t => t.enabled = isMicOn)
    const btn = document.getElementById('previewMicBtn')
    if (btn) { btn.textContent = isMicOn ? '🎤 Mic On' : '🔇 Mic Off'; btn.className = 'meet-ctrl-btn' + (isMicOn ? '' : ' meet-ctrl-off') }
}

window.togglePreviewCam = function () {
    isCamOn = !isCamOn
    localStream?.getVideoTracks().forEach(t => t.enabled = isCamOn)
    const btn = document.getElementById('previewCamBtn')
    if (btn) { btn.textContent = isCamOn ? '📷 Cam On' : '📵 Cam Off'; btn.className = 'meet-ctrl-btn' + (isCamOn ? '' : ' meet-ctrl-off') }
    const p = document.getElementById('previewVideo')
    if (p) p.style.opacity = isCamOn ? '1' : '0.3'
}