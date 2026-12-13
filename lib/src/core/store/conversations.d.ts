export interface ConversationLine {
    role: 'user' | 'assistant';
    speaker: string;
    text: string;
    at?: number;
}
