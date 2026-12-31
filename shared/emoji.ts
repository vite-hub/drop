const EMOJI = /^\p{RGI_Emoji}+$/v

export const isEmoji = (text: string) => EMOJI.test(text)
