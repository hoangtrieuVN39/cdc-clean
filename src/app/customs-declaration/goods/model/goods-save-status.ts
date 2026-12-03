export type GoodsSaveStatus = 'idle' | 'unsaved' | 'invalid' | 'saving' | 'saved' | 'failed'

export function getGoodsSaveStatus(saving: boolean, result: 'saved' | 'failed' | null, invalid: boolean, changedCount: number) {
    let status: GoodsSaveStatus = 'idle'
    if (saving) status = 'saving'
    else if (result === 'failed' && changedCount > 0) status = 'failed'
    else if (invalid) status = 'invalid'
    else if (changedCount > 0) status = 'unsaved'
    else if (result === 'saved') status = 'saved'
    const hasUnsaved = status === 'unsaved' || status === 'invalid' || status === 'saving' || status === 'failed'
    return { status, hasUnsaved }
}
