# Term Project — 지식 저장소

노드, 연결선, 텍스트 박스로 학습 내용을 정리하는 Vue 웹 애플리케이션입니다. Firebase Authentication으로 로그인하고, 사용자가 만든 항목은 Cloud Firestore에 저장합니다.

## 1. 설치

Node.js 22.18 이상인 22.x 버전 또는 Node.js 24.12 이상이 필요합니다. 아래 명령으로 저장소를 내려받고 의존성을 설치합니다.

```sh
git clone https://github.com/Roxxog/term_project.git
cd term_project
npm ci
```

## 2. Firebase 설정

1. Firebase 프로젝트에 웹 앱을 등록하고 웹 앱의 설정 값을 확인합니다.
2. Firebase Authentication에서 이메일/비밀번호 로그인 방식을 활성화합니다.
3. Cloud Firestore의 기본 데이터베이스를 만들고, Firebase 콘솔의 Firestore 규칙에 이 저장소의 `firestore.rules` 내용을 적용합니다.
4. 프로젝트 루트의 `.env.example`을 `.env.local`로 복사하고 아래 항목을 해당 Firebase 웹 앱의 값으로 채웁니다.

| 환경 변수 | Firebase 웹 앱 설정 값 |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

Firestore는 사용자 UID 아래에 `nodes`, `connections`, `textBoxes` 컬렉션을 둡니다. `firestore.rules`는 로그인한 사용자의 UID가 문서 경로의 UID와 일치할 때만 접근을 허용하며, 연결선의 생성과 수정에는 추가 조건을 적용합니다.

## 3. 로컬 실행

```sh
npm run dev
```

터미널에 표시된 로컬 주소를 브라우저에서 엽니다. 회원가입 또는 로그인한 뒤 홈에서 노드와 텍스트 박스를 추가할 수 있습니다.

## 4. 빌드와 테스트

| 명령 | 동작 |
|---|---|
| `npm run build` | 타입 검사와 프로덕션 빌드를 실행합니다. 결과물은 `dist/`에 생성됩니다. |
| `npm run preview` | 빌드한 `dist/`를 로컬에서 미리 봅니다. 빌드 후 실행합니다. |
| `npm run test:unit -- --run` | Vitest 단위 테스트를 한 번 실행합니다. |
| `npm run type-check` | TypeScript 타입 검사만 실행합니다. |

단위 테스트는 저장소의 모의 구현을 사용합니다. 실제 Firebase 연동은 로컬 화면에서 회원가입·로그인한 뒤 항목을 저장하고, 새로고침 후 같은 데이터가 다시 표시되는지 확인합니다.

Windows PowerShell에서 `npm.ps1`이 실행 정책에 의해 차단되면 위 명령의 `npm` 대신 `npm.cmd`를 사용합니다.
