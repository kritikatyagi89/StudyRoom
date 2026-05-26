import { initMeeting } from './meeting.js'
import { supabase } from './supabase.js'
import { isDemoUser } from './auth.js'

let meetingInitialized = false

window.onload = async function () {
    if (isDemoUser()) {
        loadClassroom()
        showTab('notes')
        restoreActiveTab()
        return
    }

    let { data: { user } } = await supabase.auth.getUser()
    if (!user) {
        window.location.href = 'index.html'
        return
    }

    loadClassroom()
    showTab('notes')
    restoreActiveTab()
}

function loadClassroom() {
    let classroom = JSON.parse(localStorage.getItem('currentClassroom'))
    if (!classroom) {
        window.location.href = 'dashboard.html'
        return
    }
    document.getElementById('classroomTitle').textContent   = classroom.name
    document.getElementById('classroomSubject').textContent = classroom.subject + '  ·  Code: ' + classroom.code
}

function restoreActiveTab() {
    const tab = sessionStorage.getItem('restoreTab')
    if (tab) {
        sessionStorage.removeItem('restoreTab')
        showTab(tab)
    }
}

function showTab(tab) {
    document.getElementById('notesTab').style.display    = 'none'
    document.getElementById('quizTab').style.display     = 'none'
    document.getElementById('meetingTab').style.display  = 'none'

    document.querySelectorAll('.classroom-tab').forEach(btn => btn.classList.remove('active'))

    if (tab === 'notes') {
        document.getElementById('notesTab').style.display = 'block'
        document.querySelectorAll('.classroom-tab')[0].classList.add('active')
    } else if (tab === 'quiz') {
        document.getElementById('quizTab').style.display = 'block'
        document.querySelectorAll('.classroom-tab')[1].classList.add('active')
    } else if (tab === 'meeting') {
        document.getElementById('meetingTab').style.display = 'block'
        document.querySelectorAll('.classroom-tab')[2].classList.add('active')
        if (!meetingInitialized) {
            meetingInitialized = true
            initMeeting()
        }
    }
}

function goBack() { window.location.href = 'dashboard.html' }

async function logout() {
    if (!isDemoUser()) await supabase.auth.signOut()
    localStorage.clear()
    window.location.href = 'index.html'
}

window.showTab = showTab
window.goBack  = goBack
window.logout  = logout