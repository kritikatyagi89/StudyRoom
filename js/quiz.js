import { supabase } from './supabase.js'
import { isDemoUser } from './auth.js'

// ───────────────────────────────────────────────
// CONFIG — AI backend URL
// Change this to your Render URL once deployed!
// ───────────────────────────────────────────────
const MC_QZ_URL = window.AI_BACKEND_URL || 'http://127.0.0.1:5000'

// =====================
// ON PAGE LOAD
// =====================
window.onload = function () {
    checkBackendStatus()
    initAIGenerator()
    loadAIQuizHistory()
    checkForQuizResult()
}

// =====================
// CHECK FOR RETURNED QUIZ RESULT (save to Supabase)
// =====================
async function checkForQuizResult() {
    const params   = new URLSearchParams(window.location.search)
    const quizId   = params.get('quiz_result')
    if (!quizId) return

    window.history.replaceState({}, '', window.location.pathname)

    try {
        const res  = await fetch(`${MC_QZ_URL}/api/result/${quizId}`)
        if (!res.ok) return
        const data = await res.json()

        let { data: { user } } = await supabase.auth.getUser()
        if (!user) return

        let classroom = JSON.parse(localStorage.getItem('currentClassroom'))

        await supabase.from('quiz_results').insert([{
            user_id:      user.id,
            classroom_id: classroom.id,
            quiz_id:      quizId,
            quiz_name:    data.name || 'AI Quiz',
            score:        data.score || 0,
            total:        data.total || 0,
            score_pct:    data.score_pct || 0,
            taken_at:     new Date().toISOString()
        }])

    } catch (e) {
        console.log('Could not save quiz result:', e.message)
    }
}

// =====================
// BACKEND STATUS CHECK
// =====================
async function checkBackendStatus() {
    const dot  = document.getElementById('statusDot')
    const text = document.getElementById('statusText')
    const card = document.getElementById('aiGenCard')
    if (!dot || !text) return

    try {
        const res = await fetch(`${MC_QZ_URL}/api/quizzes`, { signal: AbortSignal.timeout(2000) })
        if (res.ok) {
            dot.className        = 'status-dot online'
            text.textContent     = 'AI Backend: Online'
            card.classList.remove('backend-offline')
        } else throw new Error()
    } catch (e) {
        dot.className    = 'status-dot offline'
        text.textContent = 'AI Backend: Offline'
        card.classList.add('backend-offline')
    }
}

// =====================
// AI GENERATOR
// =====================
function initAIGenerator() {
    const form       = document.getElementById('aiGenerateForm')
    const slider     = document.getElementById('aiQuestionCount')
    const qDisplay   = document.getElementById('aiQCountDisplay')
    const timerInput = document.getElementById('aiTimerMinutes')
    const timerDisp  = document.getElementById('aiTimerDisplay')

    if (!form) return

    slider.addEventListener('input', (e) => {
        qDisplay.textContent  = e.target.value
        timerInput.value      = Math.round(e.target.value * 1.5)
        timerDisp.textContent = timerInput.value
    })

    timerInput.addEventListener('input', (e) => {
        timerDisp.textContent = e.target.value
    })

    const loadingMessages = [
        'Connecting to Gemini AI…',
        'Analyzing your topic…',
        'Crafting exam-grade questions…',
        'Calibrating difficulty…',
        'Generating explanations…',
        'Validating answer keys…',
        'Almost there…',
    ]

    form.addEventListener('submit', async (e) => {
        e.preventDefault()
        const prompt = document.getElementById('aiPromptInput').value.trim()
        const numQ   = parseInt(slider.value) || 20
        const timer  = parseInt(timerInput.value) || Math.round(numQ * 1.5)

        if (!prompt) {
            alert('Please describe what you want to be quizzed on.')
            return
        }

        const btn     = document.getElementById('aiGenerateBtn')
        const btnText = document.getElementById('aiGenerateBtnText')
        const spinner = document.getElementById('aiSpinner')

        btn.disabled          = true
        spinner.style.display = 'inline-block'

        let msgIdx = 0
        const msgTimer = setInterval(() => {
            btnText.textContent = loadingMessages[msgIdx % loadingMessages.length]
            msgIdx++
        }, 3000)

        try {
            const res  = await fetch(`${MC_QZ_URL}/api/generate-topic`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({ prompt, num_questions: numQ, timer_minutes: timer }),
            })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || 'Generation failed')

            clearInterval(msgTimer)
            sessionStorage.setItem('restoreTab', 'quiz')

            const returnUrl = encodeURIComponent(window.location.href + '?quiz_result=' + data.quiz_id)
            window.location.href = `${MC_QZ_URL}/quiz?id=${data.quiz_id}&return=${returnUrl}`

        } catch (err) {
            clearInterval(msgTimer)
            alert('AI Quiz Error: ' + err.message + '\n\nMake sure the Flask backend is running.')
        } finally {
            btn.disabled          = false
            btnText.textContent   = '✨ Generate Quiz'
            spinner.style.display = 'none'
        }
    })
}

// =====================
// AI QUIZ HISTORY (from Supabase)
// =====================
async function loadAIQuizHistory() {
    const listEl = document.getElementById('aiQuizHistory')
    if (!listEl) return

    let classroom = JSON.parse(localStorage.getItem('currentClassroom'))
    let { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    let { data: results, error } = await supabase
        .from('quiz_results')
        .select('*')
        .eq('user_id', user.id)
        .eq('classroom_id', classroom.id)
        .order('taken_at', { ascending: false })
        .limit(10)

    let flaskHistory = []
    try {
        const res = await fetch(`${MC_QZ_URL}/api/quizzes`, { signal: AbortSignal.timeout(2000) })
        if (res.ok) flaskHistory = await res.json()
    } catch (e) {}

    if (error || (!results?.length && !flaskHistory.length)) {
        listEl.innerHTML = '<div class="ai-empty-state">No quiz history yet. Start your first AI quiz!</div>'
        return
    }

    listEl.innerHTML = ''

    if (results && results.length > 0) {
        results.forEach(r => {
            const item = document.createElement('div')
            item.className = 'ai-quiz-item'
            item.innerHTML = `
                <div class="ai-quiz-item-info">
                    <div class="ai-quiz-item-title">${r.quiz_name}</div>
                    <div class="ai-quiz-item-meta">
                        <span class="ai-badge badge-ai">🎯 AI</span>
                        Score: ${r.score}/${r.total} · ${r.score_pct}%
                        · ${new Date(r.taken_at).toLocaleDateString()}
                    </div>
                </div>
                <div class="ai-quiz-item-actions">
                    <button class="btn btn-primary ai-action-btn" onclick="aiRetake('${r.quiz_id}')">Retake</button>
                    <button class="btn btn-secondary ai-action-btn" onclick="aiViewResult('${r.quiz_id}')">Result</button>
                </div>
            `
            listEl.appendChild(item)
        })
    } else {
        // ✅ FIX: guard against undefined q.name
        flaskHistory.slice(0, 10).forEach(q => {
            const item = document.createElement('div')
            item.className = 'ai-quiz-item'
            const rawName      = q.name || q.quiz_name || 'AI Quiz'
            const displayTitle = rawName.charAt(0).toUpperCase() + rawName.slice(1)
            item.innerHTML = `
                <div class="ai-quiz-item-info">
                    <div class="ai-quiz-item-title">${displayTitle}</div>
                    <div class="ai-quiz-item-meta">
                        <span class="ai-badge badge-ai">🎯 AI</span>
                        ${q.count} Qs · ${q.timer} min
                    </div>
                </div>
                <div class="ai-quiz-item-actions">
                    <button class="btn btn-primary ai-action-btn" onclick="aiRetake('${q.id}')">Start</button>
                    ${q.score_pct !== null ? `<button class="btn btn-secondary ai-action-btn" onclick="aiViewResult('${q.id}')">Result (${q.score_pct}%)</button>` : ''}
                </div>
            `
            listEl.appendChild(item)
        })
    }
}

window.aiRetake = function (id) {
    sessionStorage.removeItem(`answers_${id}`)
    sessionStorage.setItem('restoreTab', 'quiz')
    const returnUrl = encodeURIComponent(window.location.href + '?quiz_result=' + id)
    window.location.href = `${MC_QZ_URL}/quiz?id=${id}&return=${returnUrl}`
}

window.aiViewResult = function (id) {
    sessionStorage.setItem('restoreTab', 'quiz')
    const returnUrl = encodeURIComponent(window.location.href)
    window.location.href = `${MC_QZ_URL}/result?id=${id}&return=${returnUrl}`
}