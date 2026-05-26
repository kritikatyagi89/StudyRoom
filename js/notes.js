import { supabase } from './supabase.js'


window.addEventListener('load', function () {
    renderNotes()
})

function showUploadModal() {
    document.getElementById('uploadModal').style.display = 'flex'
}

function hideUploadModal() {
    document.getElementById('uploadModal').style.display = 'none'
}

function hideAllModals() {
    document.getElementById('uploadModal').style.display = 'none'
    const cqm = document.getElementById('createQuizModal')
    if (cqm) cqm.style.display = 'none'
}

// =====================
// UPLOAD NOTE
// =====================
async function uploadNote() {
    let title = document.getElementById('noteTitle').value.trim()
    let desc  = document.getElementById('noteDesc').value.trim()
    let file  = document.getElementById('noteFile').files[0]

    if (!title || !file) {
        alert('Please enter a title and select a file')
        return
    }

    let { data: { user } } = await supabase.auth.getUser()
    let classroom = JSON.parse(localStorage.getItem('currentClassroom'))

    // Upload file to Supabase Storage
    let filePath = classroom.id + '/' + Date.now() + '_' + file.name

    let { error: uploadError } = await supabase.storage
        .from('notes')
        .upload(filePath, file)

    if (uploadError) {
        alert('Error uploading file: ' + uploadError.message)
        return
    }

    // Get public URL
    let { data: urlData } = supabase.storage
        .from('notes')
        .getPublicUrl(filePath)

    // Save note to DB — no file_path column to avoid schema cache issues
    let { error: dbError } = await supabase
        .from('notes')
        .insert([{
            title:        title,
            description:  desc,
            file_name:    file.name,
            file_url:     urlData.publicUrl,
            classroom_id: classroom.id,
            uploaded_by:  user.id
        }])

    if (dbError) {
        alert('Error saving note: ' + dbError.message)
        return
    }

    hideUploadModal()
    document.getElementById('noteTitle').value = ''
    document.getElementById('noteDesc').value  = ''
    document.getElementById('noteFile').value  = ''

    renderNotes()
}

// =====================
// DELETE NOTE
// =====================
async function deleteNote(noteId, fileUrl) {
    if (!confirm('Delete this note? This cannot be undone.')) return

    let { data: { user } } = await supabase.auth.getUser()

    // Extract storage path from public URL
    // URL format: .../storage/v1/object/public/notes/CLASSROOM_ID/TIMESTAMP_filename
    try {
        const urlObj   = new URL(fileUrl)
        const marker   = '/object/public/notes/'
        const idx      = urlObj.pathname.indexOf(marker)
        if (idx !== -1) {
            const storagePath = urlObj.pathname.slice(idx + marker.length)
            await supabase.storage.from('notes').remove([decodeURIComponent(storagePath)])
        }
    } catch (e) {
        console.log('Could not delete from storage:', e.message)
    }

    // Delete from DB
    let { error } = await supabase
        .from('notes')
        .delete()
        .eq('id', noteId)
        .eq('uploaded_by', user.id)

    if (error) {
        alert('Could not delete note: ' + error.message)
        return
    }

    renderNotes()
}

// =====================
// RENDER NOTES
// =====================
async function renderNotes() {
    let classroom = JSON.parse(localStorage.getItem('currentClassroom'))
    let grid      = document.getElementById('notesGrid')
    let emptyMsg  = document.getElementById('emptyNotes')

    let { data: { user } } = await supabase.auth.getUser()

    let { data: notes, error } = await supabase
        .from('notes')
        .select('*')
        .eq('classroom_id', classroom.id)
        .order('created_at', { ascending: false })

    if (error) {
        console.log('Error loading notes:', error.message)
        return
    }

    if (!notes || notes.length === 0) {
        emptyMsg.style.display = 'block'
        grid.innerHTML = ''
        return
    }

    emptyMsg.style.display = 'none'
    grid.innerHTML = ''

    notes.forEach(function (note) {
        let isOwner = user && note.uploaded_by === user.id
        let card    = document.createElement('div')
        card.className = 'note-card'
        card.innerHTML = `
            <div class="note-icon">📄</div>
            <div class="note-info">
                <h4>${note.title}</h4>
                <p>${note.description || 'No description'} · ${note.file_name}</p>
            </div>
            <div class="note-actions">
                <a href="${note.file_url}" target="_blank" class="btn btn-small">Download</a>
                ${isOwner ? `<button class="btn btn-small btn-danger" onclick="deleteNote('${note.id}', '${note.file_url}')">🗑 Delete</button>` : ''}
            </div>
        `
        grid.appendChild(card)
    })
}

window.showUploadModal = showUploadModal
window.hideUploadModal = hideUploadModal
window.uploadNote      = uploadNote
window.deleteNote      = deleteNote
window.hideAllModals   = hideAllModals