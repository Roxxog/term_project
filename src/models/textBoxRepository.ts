import { collection, doc, getDocs, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { TextBox } from './TextBox'

function textBoxCollection(uid: string) {
  return collection(db, 'users', uid, 'textBoxes')
}

export function createTextBox(uid: string, parentId: string | null) {
  return new TextBox(doc(textBoxCollection(uid)).id, parentId)
}

export async function loadTextBoxes(uid: string) {
  const snapshot = await getDocs(textBoxCollection(uid))
  return snapshot.docs.map((document) => {
    const data = document.data()
    const textBox = new TextBox(document.id, typeof data.parentId === 'string' ? data.parentId : null)
    textBox.setText(typeof data.text === 'string' ? data.text : '')
    textBox.moveTo(Number.isFinite(data.x) ? data.x : 0, Number.isFinite(data.y) ? data.y : 0)
    textBox.resizeTo(
      Number.isFinite(data.width) ? data.width : textBox.width,
      Number.isFinite(data.height) ? data.height : textBox.height,
    )
    return textBox
  })
}

export function saveTextBox(uid: string, textBox: TextBox) {
  const { parentId, text, x, y, width, height } = textBox
  return setDoc(doc(textBoxCollection(uid), textBox.id), { parentId, text, x, y, width, height })
}
