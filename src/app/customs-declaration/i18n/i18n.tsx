'use client'

import { createContext, useContext, type ReactNode } from 'react'

import { viMessages, type MessageKey } from './messages.vi'

export type TranslateParams = Readonly<Record<string, string | number>>
export type Translate = (key: MessageKey, params?: TranslateParams) => string

export function createTranslator(messages: Readonly<Record<MessageKey, string>> = viMessages): Translate {
  return (key, params) =>
    Object.entries(params ?? {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), messages[key])
}

const defaultTranslate = createTranslator()
const TranslateContext = createContext<Translate>(defaultTranslate)

export function I18nProvider({ translate = defaultTranslate, children }: { translate?: Translate; children: ReactNode }) {
  return <TranslateContext.Provider value={translate}>{children}</TranslateContext.Provider>
}

export function useT(): Translate {
  return useContext(TranslateContext)
}

export type { MessageKey }
