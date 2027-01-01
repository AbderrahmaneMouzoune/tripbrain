import { activityQuestion, AI_ASSISTANTS } from '../ai-assistants'

describe('activityQuestion', () => {
  it('nomme l’activité et la ville', () => {
    const question = activityQuestion({ name: ' Yu Garden ' }, 'Shanghai')
    expect(question).toContain('« Yu Garden »')
    expect(question).toContain('à Shanghai')
  })

  it('se passe de la ville quand elle manque', () => {
    expect(activityQuestion({ name: 'Yu Garden' }, ' ')).toMatch(
      /^C’est quoi « Yu Garden » \?/,
    )
  })

  it('ne demande rien sur une activité sans nom', () => {
    expect(activityQuestion({ name: '  ' }, 'Shanghai')).toBeNull()
  })
})

describe('AI_ASSISTANTS', () => {
  const question = 'C’est quoi « Bed & Breakfast #1 » ?'

  it.each(AI_ASSISTANTS.filter((a) => a.prefills))(
    '$name reçoit la question entière, caractères réservés compris',
    (assistant) => {
      const url = new URL(assistant.buildUrl(question))
      expect(url.protocol).toBe('https:')
      expect(url.searchParams.get('q')).toBe(question)
    },
  )

  it('Gemini s’ouvre sans la question, qui reste à coller', () => {
    const gemini = AI_ASSISTANTS.find((a) => a.id === 'gemini')
    expect(gemini?.prefills).toBe(false)
    expect(gemini?.buildUrl(question)).toBe('https://gemini.google.com/app')
  })
})
