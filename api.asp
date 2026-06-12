<%@ Language="VBScript" %>
<%
Response.ContentType = "application/json"
Response.Charset = "utf-8"

Dim action
action = Request.QueryString("action")

' ============================================================
' SECTION 1: SESSION / AUTH + CSRF + RATE LIMITING
' ============================================================

Function IsAuthenticated()
    IsAuthenticated = False
    If Not IsEmpty(Session("user_id")) Then
        If Session("user_id") <> "" Then
            IsAuthenticated = True
        End If
    End If
End Function

Function RequireAuth()
    RequireAuth = False
    If Not IsAuthenticated() Then
        Response.Write "{""error"":""not authenticated"",""code"":401}"
        Response.End
    End If
    RequireAuth = True
End Function

Function IsAdmin()
    IsAdmin = False
    If IsAuthenticated() Then
        If Session("role") = "admin" Then
            IsAdmin = True
        End If
    End If
End Function

Function RequireAdmin()
    RequireAdmin = False
    If Not RequireAuth() Then Exit Function
    If Not IsAdmin() Then
        Response.Write "{""error"":""admin required"",""code"":403}"
        Response.End
    End If
    RequireAdmin = True
End Function

Function GenerateCSRFToken()
    Dim token, i, chars
    chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    Randomize Timer
    token = ""
    For i = 1 To 32
        token = token & Mid(chars, Int(Rnd * Len(chars)) + 1, 1)
    Next
    GenerateCSRFToken = token
End Function

Sub EnsureCSRFToken()
    If IsEmpty(Session("csrf_token")) Or Session("csrf_token") = "" Then
        Session("csrf_token") = GenerateCSRFToken()
    End If
End Sub

Function ValidateCSRFToken()
    ValidateCSRFToken = False
    Dim submitted
    submitted = Request.Form("csrf_token")
    If submitted <> "" And Not IsEmpty(Session("csrf_token")) Then
        If submitted = Session("csrf_token") Then
            ValidateCSRFToken = True
        End If
    End If
End Function

Sub RequireCSRF()
    If Not ValidateCSRFToken() Then
        Response.Write "{""error"":""invalid CSRF token"",""code"":403}"
        Response.End
    End If
End Sub

Function GetLoginAttempts(ip)
    GetLoginAttempts = 0
    Dim stored
    If Not IsEmpty(Application("rl_" & ip)) Then
        stored = Application("rl_" & ip)
        If IsArray(stored) Then
            If Timer - stored(1) < 900 Then
                GetLoginAttempts = stored(0)
            Else
                Application.Lock
                Application("rl_" & ip) = Array(0, Timer)
                Application.UnLock
            End If
        End If
    End If
End Function

Sub RecordLoginAttempt(ip)
    Dim attempts, stored
    attempts = 1
    If Not IsEmpty(Application("rl_" & ip)) Then
        stored = Application("rl_" & ip)
        If IsArray(stored) Then
            If Timer - stored(1) < 900 Then
                attempts = stored(0) + 1
            End If
        End If
    End If
    Application.Lock
    Application("rl_" & ip) = Array(attempts, Timer)
    Application.UnLock
End Sub

Sub ClearLoginAttempt(ip)
    Application.Lock
    Application("rl_" & ip) = Array(0, Timer)
    Application.UnLock
End Sub

Function GetClientIP()
    GetClientIP = Request.ServerVariables("REMOTE_ADDR")
    If GetClientIP = "" Then GetClientIP = "127.0.0.1"
End Function

Sub DoLogin()
    Dim username, password, conn, rs, sql, clientIP, attempts
    clientIP = GetClientIP()
    attempts = GetLoginAttempts(clientIP)

    If attempts >= 5 Then
        Response.Write "{""error"":""too many attempts, try again in 15 minutes"",""code"":429}"
        Exit Sub
    End If

    username = Request.Form("username")
    password = Request.Form("password")

    If username = "" Or password = "" Then
        Response.Write "{""error"":""username and password required"",""code"":400}"
        Exit Sub
    End If

    Set conn = OpenDB()
    Set rs = Server.CreateObject("ADODB.Recordset")
    sql = "SELECT id, username, display_name, role, password FROM users WHERE username=" & SQLEscape(username)
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly

    If rs.EOF Then
        RecordLoginAttempt clientIP
        rs.Close
        conn.Close
        Response.Write "{""error"":""invalid credentials"",""code"":401}"
        Exit Sub
    End If

    Dim storedHash
    storedHash = CStr(rs("password"))
    Dim hasher
    Set hasher = ASPPY.crypto
    If Not hasher.Verify(password, storedHash) Then
        RecordLoginAttempt clientIP
        rs.Close
        conn.Close
        Response.Write "{""error"":""invalid credentials"",""code"":401}"
        Exit Sub
    End If

    ClearLoginAttempt clientIP

    Session("user_id") = CStr(rs("id"))
    Session("username") = CStr(rs("username"))
    Session("display_name") = CStr(rs("display_name"))
    Session("role") = CStr(rs("role"))

    EnsureCSRFToken()

    Response.Write "{""ok"":true,""user"":{""id"":" & rs("id") & ",""username"":""" & JS(rs("username")) & """,""display_name"":""" & JS(rs("display_name")) & """,""role"":""" & JS(rs("role")) & """},""csrf_token"":""" & Session("csrf_token") & """}"
    rs.Close
    conn.Close
End Sub

Sub DoLogout()
    RequireAuth
    RequireCSRF
    Session.Abandon
    Response.Write "{""ok"":true}"
End Sub

Sub DoCheckAuth()
    If IsAuthenticated() Then
        EnsureCSRFToken()
        Response.Write "{""authenticated"":true,""user"":{""id"":" & Session("user_id") & ",""username"":""" & JS(CStr(Session("username"))) & """,""display_name"":""" & JS(CStr(Session("display_name"))) & """,""role"":""" & JS(CStr(Session("role"))) & """},""csrf_token"":""" & Session("csrf_token") & """}"
    Else
        Response.Write "{""authenticated"":false}"
    End If
End Sub

' ============================================================
' SECTION 2: DATABASE ACCESS
' ============================================================

Function OpenDB()
    Dim dbPath, conn, fso
    dbPath = Server.MapPath("crm.sqlite")
    Set fso = Server.CreateObject("Scripting.FileSystemObject")
    If Not fso.FileExists(dbPath) Then
        Dim f
        Set f = fso.CreateTextFile(dbPath, True)
        f.Close
    End If
    Set conn = Server.CreateObject("ADODB.Connection")
    conn.Open "Provider=SQLite;Data Source=" & dbPath & ";AutoEscapeSQL=True"
    Set OpenDB = conn
End Function

Sub InitDB()
    Dim conn
    Set conn = OpenDB()

    conn.Execute "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL, display_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at TEXT DEFAULT (datetime('now')))"
    conn.Execute "CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, address1 TEXT, address2 TEXT, phone TEXT, email TEXT, website TEXT, notes TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))"
    conn.Execute "CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT NOT NULL, last_name TEXT NOT NULL, email TEXT, phone TEXT, company_id INTEGER, title TEXT, notes TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')), FOREIGN KEY (company_id) REFERENCES companies(id))"
    conn.Execute "CREATE INDEX IF NOT EXISTS idx_contacts_company_id ON contacts(company_id)"
    conn.Execute "CREATE INDEX IF NOT EXISTS idx_contacts_name ON contacts(last_name, first_name)"
    conn.Execute "CREATE TABLE IF NOT EXISTS deals (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, value REAL DEFAULT 0, stage TEXT DEFAULT 'Lead', contact_id INTEGER, company_id INTEGER, notes TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')), FOREIGN KEY (contact_id) REFERENCES contacts(id), FOREIGN KEY (company_id) REFERENCES companies(id))"
    conn.Execute "CREATE TABLE IF NOT EXISTS activities (id INTEGER PRIMARY KEY AUTOINCREMENT, contact_id INTEGER, deal_id INTEGER, user_id INTEGER, activity_type TEXT NOT NULL, subject TEXT, description TEXT, created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY (contact_id) REFERENCES contacts(id), FOREIGN KEY (deal_id) REFERENCES deals(id), FOREIGN KEY (user_id) REFERENCES users(id))"
    conn.Execute "CREATE TABLE IF NOT EXISTS emails (id INTEGER PRIMARY KEY AUTOINCREMENT, contact_id INTEGER, deal_id INTEGER, user_id INTEGER, subject TEXT, body TEXT, direction TEXT DEFAULT 'outgoing', created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY (contact_id) REFERENCES contacts(id), FOREIGN KEY (deal_id) REFERENCES deals(id), FOREIGN KEY (user_id) REFERENCES users(id))"
    conn.Execute "CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, contact_id INTEGER, deal_id INTEGER, user_id INTEGER, title TEXT NOT NULL, due_date TEXT, completed INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY (contact_id) REFERENCES contacts(id), FOREIGN KEY (deal_id) REFERENCES deals(id), FOREIGN KEY (user_id) REFERENCES users(id))"
    conn.Execute "CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, entity_type TEXT, entity_id INTEGER, action TEXT, details TEXT, created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY (user_id) REFERENCES users(id))"
    conn.Execute "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)"

    Dim rs, hasher, hashedpw
    On Error Resume Next
    conn.Execute "ALTER TABLE users ADD COLUMN email TEXT"
    On Error GoTo 0

    On Error Resume Next
    conn.Execute "ALTER TABLE companies ADD COLUMN address1 TEXT"
    conn.Execute "ALTER TABLE companies ADD COLUMN address2 TEXT"
    On Error GoTo 0

    Set rs = conn.Execute("SELECT COUNT(*) AS cnt FROM users")
    If rs("cnt") = 0 Then
        Set hasher = ASPPY.crypto
        hashedpw = hasher.Hash("admin")
        conn.Execute "INSERT INTO users (username, password, display_name, role) VALUES ('admin', " & SQLEscape(hashedpw) & ", 'Administrator', 'admin')"
    End If
    rs.Close
    conn.Close
End Sub

Sub LogAudit(conn, entityType, entityId, action, details)
    Dim userId
    userId = 0
    On Error Resume Next
    userId = Session("user_id")
    On Error GoTo 0
    conn.Execute "INSERT INTO audit_log (user_id, entity_type, entity_id, action, details) VALUES (" & userId & "," & SQLEscape(entityType) & "," & entityId & "," & SQLEscape(action) & "," & SQLEscape(details) & ")"
End Sub

Function SQLEscape(val)
    SQLEscape = "'" & Replace(CStr(val), "'", "''") & "'"
End Function

Function JS(val)
    Dim s
    s = CStr(val)
    s = Replace(s, "\", "\\")
    s = Replace(s, """", "\""")
    s = Replace(s, vbCrLf, "\n")
    s = Replace(s, vbLf, "\n")
    s = Replace(s, vbCr, "")
    s = Replace(s, vbTab, "\t")
    JS = s
End Function

Function NV(val)
    If IsNull(val) Or IsEmpty(val) Then
        NV = ""
    Else
        NV = CStr(val)
    End If
End Function

Function NVInt(val)
    If IsNull(val) Or IsEmpty(val) Or val = "" Then
        NVInt = "null"
    Else
        NVInt = CInt(val)
    End If
End Function

Function NVIntObj(val)
    If IsNull(val) Or IsEmpty(val) Or val = "" Then
        NVIntObj = Null
    Else
        NVIntObj = CInt(val)
    End If
End Function

Function GetSettingVal(key, defaultVal)
    GetSettingVal = defaultVal
    Dim conn, rs
    On Error Resume Next
    Set conn = OpenDB()
    Set rs = conn.Execute("SELECT value FROM settings WHERE key=" & SQLEscape(key))
    If Not rs.EOF Then
        If Not IsNull(rs("value")) Then GetSettingVal = CStr(rs("value"))
    End If
    rs.Close
    conn.Close
    On Error GoTo 0
End Function

Function GenerateRandomPassword()
    Dim chars, i, pw
    chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%"
    Randomize Timer
    pw = ""
    For i = 1 To 12
        pw = pw & Mid(chars, Int(Rnd * Len(chars)) + 1, 1)
    Next
    GenerateRandomPassword = pw
End Function

Function TrySendEmail(toAddress, subject, body)
    TrySendEmail = False
    Dim smtpServer, smtpPort, smtpUser, smtpPass, useSSL, fromEmail, fromName
    smtpServer = GetSettingVal("smtp_server", "")
    smtpPort = GetSettingVal("smtp_port", "25")
    smtpUser = GetSettingVal("smtp_user", "")
    smtpPass = GetSettingVal("smtp_pass", "")
    useSSL = GetSettingVal("smtp_use_ssl", "0")
    fromEmail = GetSettingVal("smtp_from_email", "")
    fromName = GetSettingVal("smtp_from_name", "")
    If smtpServer = "" Then Exit Function
    If toAddress = "" Then Exit Function

    Dim cdoMsg
    On Error Resume Next

    Set cdoMsg = Server.CreateObject("CDO.Message")
    If Err.Number <> 0 Then
        Err.Clear
        On Error GoTo 0
        Exit Function
    End If

    Dim Flds
    Set Flds = cdoMsg.Configuration.Fields

    Flds.Item("http://schemas.microsoft.com/cdo/configuration/sendusing") = 2
    Flds.Item("http://schemas.microsoft.com/cdo/configuration/smtpserver") = smtpServer
    Flds.Item("http://schemas.microsoft.com/cdo/configuration/smtpserverport") = CInt(smtpPort)
    If useSSL = "1" Then
        Flds.Item("http://schemas.microsoft.com/cdo/configuration/smtpusessl") = True
    End If
    If smtpUser <> "" Then
        Flds.Item("http://schemas.microsoft.com/cdo/configuration/smtpauthenticate") = 1
        Flds.Item("http://schemas.microsoft.com/cdo/configuration/sendusername") = smtpUser
        Flds.Item("http://schemas.microsoft.com/cdo/configuration/sendpassword") = smtpPass
    End If
    Flds.Update

    If fromName <> "" Then
        cdoMsg.From = fromName & " <" & fromEmail & ">"
    Else
        cdoMsg.From = fromEmail
    End If
    cdoMsg.To = toAddress
    cdoMsg.Subject = subject
    cdoMsg.TextBody = body
    cdoMsg.Send

    If Err.Number = 0 Then
        TrySendEmail = True
    Else
        Err.Clear
    End If

    Set cdoMsg = Nothing
    Set Flds = Nothing
    On Error GoTo 0
End Function

' --- USERS ---

Sub ListUsers()
    RequireAuth
    Dim conn, rs, items(), i, row
    Set conn = OpenDB()
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT id, username, display_name, role, email, created_at FROM users ORDER BY username", conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "username", NV(rs("username"))
        row.Add "display_name", NV(rs("display_name"))
        row.Add "role", NV(rs("role"))
        row.Add "email", NV(rs("email"))
        row.Add "created_at", NV(rs("created_at"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

Sub AddUser()
    RequireAdmin
    RequireCSRF
    Dim conn, sql, pw, hasher, hashedpw
    pw = Request.Form("password")
    If pw = "" Then
        Response.Write "{""error"":""password required"",""code"":400}"
        Exit Sub
    End If
    Set hasher = ASPPY.crypto
    hashedpw = hasher.Hash(pw)
    Set conn = OpenDB()
    sql = "INSERT INTO users (username, password, display_name, role, email) VALUES (" & _
          SQLEscape(Request.Form("username")) & "," & _
          SQLEscape(hashedpw) & "," & _
          SQLEscape(Request.Form("display_name")) & "," & _
          SQLEscape(Request.Form("role")) & "," & _
          SQLEscape(Request.Form("email")) & ")"
    conn.Execute sql
    Dim rs
    Set rs = conn.Execute("SELECT last_insert_rowid() AS newid")
    Dim newId
    newId = rs("newid")
    rs.Close
    conn.Close
    Response.Write "{""ok"":true,""id"":" & newId & "}"
End Sub

Sub UpdateUser()
    RequireAdmin
    RequireCSRF
    Dim id, conn, sql, pw, hasher, hashedpw
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    pw = Request.Form("password")
    If pw <> "" Then
        Set hasher = ASPPY.crypto
        hashedpw = hasher.Hash(pw)
        sql = "UPDATE users SET username=" & SQLEscape(Request.Form("username")) & ",password=" & SQLEscape(hashedpw) & ",display_name=" & SQLEscape(Request.Form("display_name")) & ",role=" & SQLEscape(Request.Form("role")) & ",email=" & SQLEscape(Request.Form("email")) & " WHERE id=" & CInt(id)
    Else
        sql = "UPDATE users SET username=" & SQLEscape(Request.Form("username")) & ",display_name=" & SQLEscape(Request.Form("display_name")) & ",role=" & SQLEscape(Request.Form("role")) & ",email=" & SQLEscape(Request.Form("email")) & " WHERE id=" & CInt(id)
    End If
    conn.Execute sql
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

Sub DeleteUser()
    RequireAdmin
    RequireCSRF
    Dim id, conn
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    If CInt(id) = CInt(Session("user_id")) Then
        Response.Write "{""error"":""cannot delete yourself"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    conn.Execute "DELETE FROM users WHERE id=" & CInt(id)
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

' --- COMPANIES ---

Sub ListCompanies()
    RequireAuth
    Dim conn, rs, items(), i, row
    Set conn = OpenDB()
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT id, name, address1, address2, phone, email, website, notes, created_at, updated_at FROM companies ORDER BY name", conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "name", NV(rs("name"))
        row.Add "address1", NV(rs("address1"))
        row.Add "address2", NV(rs("address2"))
        row.Add "phone", NV(rs("phone"))
        row.Add "email", NV(rs("email"))
        row.Add "website", NV(rs("website"))
        row.Add "notes", NV(rs("notes"))
        row.Add "created_at", NV(rs("created_at"))
        row.Add "updated_at", NV(rs("updated_at"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

Sub AddCompany()
    RequireAuth
    RequireCSRF
    Dim conn, sql
    Set conn = OpenDB()
    sql = "INSERT INTO companies (name, address1, address2, phone, email, website, notes) VALUES (" & _
          SQLEscape(Request.Form("name")) & "," & _
          SQLEscape(Request.Form("address1")) & "," & _
          SQLEscape(Request.Form("address2")) & "," & _
          SQLEscape(Request.Form("phone")) & "," & _
          SQLEscape(Request.Form("email")) & "," & _
          SQLEscape(Request.Form("website")) & "," & _
          SQLEscape(Request.Form("notes")) & ")"
    conn.Execute sql
    Dim rs
    Set rs = conn.Execute("SELECT last_insert_rowid() AS newid")
    Dim newId
    newId = rs("newid")
    rs.Close
    LogAudit conn, "company", newId, "create", Request.Form("name")
    conn.Close
    Response.Write "{""ok"":true,""id"":" & newId & "}"
End Sub

Sub UpdateCompany()
    RequireAuth
    RequireCSRF
    Dim id, conn
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    conn.Execute "UPDATE companies SET " & _
          "name=" & SQLEscape(Request.Form("name")) & "," & _
          "address1=" & SQLEscape(Request.Form("address1")) & "," & _
          "address2=" & SQLEscape(Request.Form("address2")) & "," & _
          "phone=" & SQLEscape(Request.Form("phone")) & "," & _
          "email=" & SQLEscape(Request.Form("email")) & "," & _
          "website=" & SQLEscape(Request.Form("website")) & "," & _
          "notes=" & SQLEscape(Request.Form("notes")) & "," & _
          "updated_at=datetime('now') " & _
          "WHERE id=" & CInt(id)
    LogAudit conn, "company", id, "update", Request.Form("name")
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

Sub DeleteCompany()
    RequireAuth
    RequireCSRF
    Dim id, conn, rsName, entityName
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Set rsName = conn.Execute("SELECT name FROM companies WHERE id=" & CInt(id))
    If Not rsName.EOF Then
        entityName = NV(rsName("name"))
    Else
        entityName = "company #" & id
    End If
    rsName.Close
    On Error Resume Next
    conn.Execute "UPDATE contacts SET company_id=NULL WHERE company_id=" & CInt(id)
    conn.Execute "UPDATE deals SET company_id=NULL WHERE company_id=" & CInt(id)
    conn.Execute "DELETE FROM companies WHERE id=" & CInt(id)
    If Err.Number <> 0 Then
        Response.Write "{""error"":""" & JS(Err.Description) & """,""code"":500}"
        Err.Clear
        On Error GoTo 0
        Exit Sub
    End If
    On Error GoTo 0
    LogAudit conn, "company", id, "delete", entityName
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

' --- CONTACTS ---

Sub ListContacts()
    RequireAuth
    Dim conn, rs, sql, count, items(), i, row
    Set conn = OpenDB()
    Set rs = Server.CreateObject("ADODB.Recordset")
    sql = "SELECT c.id, c.first_name, c.last_name, c.email, c.phone, c.company_id, co.name AS company_name, c.title, c.notes, c.created_at, c.updated_at " & _
          "FROM contacts c LEFT JOIN companies co ON c.company_id = co.id ORDER BY c.last_name, c.first_name"
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly
    count = 0
    If Not rs.EOF Then
        rs.MoveLast
        rs.MoveFirst
        count = rs.RecordCount
        ReDim items(count - 1)
        i = 0
        Do While Not rs.EOF
            Set row = Server.CreateObject("Scripting.Dictionary")
            row.Add "id", rs("id")
            row.Add "first_name", NV(rs("first_name"))
            row.Add "last_name", NV(rs("last_name"))
            row.Add "email", NV(rs("email"))
            row.Add "phone", NV(rs("phone"))
            row.Add "company_id", NVIntObj(rs("company_id"))
            row.Add "company_name", NV(rs("company_name"))
            row.Add "title", NV(rs("title"))
            row.Add "notes", NV(rs("notes"))
            row.Add "created_at", NV(rs("created_at"))
            row.Add "updated_at", NV(rs("updated_at"))
            Set items(i) = row
            i = i + 1
            rs.MoveNext
        Loop
    End If
    rs.Close
    conn.Close
    If count = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

Sub GetContact()
    RequireAuth
    Dim id, conn, rs
    id = Request.QueryString("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT c.id, c.first_name, c.last_name, c.email, c.phone, c.company_id, co.name AS company_name, c.title, c.notes, c.created_at, c.updated_at " & _
          "FROM contacts c LEFT JOIN companies co ON c.company_id = co.id WHERE c.id=" & CInt(id), conn, adOpenForwardOnly, adLockReadOnly
    If rs.EOF Then
        rs.Close
        conn.Close
        Response.Write "{""error"":""contact not found"",""code"":404}"
        Exit Sub
    End If
    Response.Write "{""id"":" & rs("id") & _
          ",""first_name"":""" & JS(rs("first_name")) & """,""last_name"":""" & JS(rs("last_name")) & """,""email"":""" & JS(rs("email")) & """,""phone"":""" & JS(rs("phone")) & """,""company_id"":" & NVInt(rs("company_id")) & _
          ",""company_name"":""" & JS(NV(rs("company_name"))) & """,""title"":""" & JS(rs("title")) & """,""notes"":""" & JS(rs("notes")) & """,""created_at"":""" & JS(rs("created_at")) & """,""updated_at"":""" & JS(rs("updated_at")) & """}"
    rs.Close
    conn.Close
End Sub

Sub AddContact()
    RequireAuth
    RequireCSRF
    Dim conn, sql, companyId
    Set conn = OpenDB()
    companyId = NVInt(Request.Form("company_id"))
    sql = "INSERT INTO contacts (first_name, last_name, email, phone, company_id, title, notes) VALUES (" & _
          SQLEscape(Request.Form("first_name")) & "," & _
          SQLEscape(Request.Form("last_name")) & "," & _
          SQLEscape(Request.Form("email")) & "," & _
          SQLEscape(Request.Form("phone")) & "," & _
          companyId & "," & _
          SQLEscape(Request.Form("title")) & "," & _
          SQLEscape(Request.Form("notes")) & ")"
    conn.Execute sql
    Dim rs
    Set rs = conn.Execute("SELECT last_insert_rowid() AS newid")
    Dim newId
    newId = rs("newid")
    rs.Close
    LogAudit conn, "contact", newId, "create", Request.Form("first_name") & " " & Request.Form("last_name")
    conn.Close
    Response.Write "{""ok"":true,""id"":" & newId & "}"
End Sub

Sub UpdateContact()
    RequireAuth
    RequireCSRF
    Dim id, conn, companyId
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    companyId = NVInt(Request.Form("company_id"))
    Set conn = OpenDB()
    conn.Execute "UPDATE contacts SET " & _
          "first_name=" & SQLEscape(Request.Form("first_name")) & "," & _
          "last_name=" & SQLEscape(Request.Form("last_name")) & "," & _
          "email=" & SQLEscape(Request.Form("email")) & "," & _
          "phone=" & SQLEscape(Request.Form("phone")) & "," & _
          "company_id=" & companyId & "," & _
          "title=" & SQLEscape(Request.Form("title")) & "," & _
          "notes=" & SQLEscape(Request.Form("notes")) & "," & _
          "updated_at=datetime('now') " & _
          "WHERE id=" & CInt(id)
    LogAudit conn, "contact", id, "update", Request.Form("first_name") & " " & Request.Form("last_name")
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

Sub DeleteContact()
    RequireAuth
    RequireCSRF
    Dim id, conn, rsName, entityName
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Set rsName = conn.Execute("SELECT first_name, last_name FROM contacts WHERE id=" & CInt(id))
    If Not rsName.EOF Then
        entityName = NV(rsName("first_name")) & " " & NV(rsName("last_name"))
    Else
        entityName = "contact #" & id
    End If
    rsName.Close
    On Error Resume Next
    conn.Execute "UPDATE deals SET contact_id=NULL WHERE contact_id=" & CInt(id)
    conn.Execute "DELETE FROM contacts WHERE id=" & CInt(id)
    If Err.Number <> 0 Then
        Response.Write "{""error"":""" & JS(Err.Description) & """,""code"":500}"
        Err.Clear
        On Error GoTo 0
        Exit Sub
    End If
    On Error GoTo 0
    LogAudit conn, "contact", id, "delete", entityName
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

' --- DEALS ---

Sub ListDeals()
    RequireAuth
    Dim conn, rs, sql, items(), i, row
    Set conn = OpenDB()
    Set rs = Server.CreateObject("ADODB.Recordset")
    sql = "SELECT d.id, d.title, d.value, d.stage, d.contact_id, " & _
          "c.first_name || ' ' || c.last_name AS contact_name, " & _
          "d.company_id, co.name AS company_name, d.notes, d.created_at, d.updated_at " & _
          "FROM deals d " & _
          "LEFT JOIN contacts c ON d.contact_id = c.id " & _
          "LEFT JOIN companies co ON d.company_id = co.id " & _
          "ORDER BY d.created_at DESC"
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "title", NV(rs("title"))
        row.Add "value", rs("value")
        row.Add "stage", NV(rs("stage"))
        row.Add "contact_id", NVIntObj(rs("contact_id"))
        row.Add "contact_name", NV(rs("contact_name"))
        row.Add "company_id", NVIntObj(rs("company_id"))
        row.Add "company_name", NV(rs("company_name"))
        row.Add "notes", NV(rs("notes"))
        row.Add "created_at", NV(rs("created_at"))
        row.Add "updated_at", NV(rs("updated_at"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

Sub AddDeal()
    RequireAuth
    RequireCSRF
    Dim conn, sql, contactId, companyId
    Set conn = OpenDB()
    contactId = NVInt(Request.Form("contact_id"))
    companyId = NVInt(Request.Form("company_id"))
    sql = "INSERT INTO deals (title, value, stage, contact_id, company_id, notes) VALUES (" & _
          SQLEscape(Request.Form("title")) & "," & _
          SQLEscape(Request.Form("value")) & "," & _
          SQLEscape(Request.Form("stage")) & "," & _
          contactId & "," & _
          companyId & "," & _
          SQLEscape(Request.Form("notes")) & ")"
    conn.Execute sql
    Dim rs
    Set rs = conn.Execute("SELECT last_insert_rowid() AS newid")
    Dim newId
    newId = rs("newid")
    rs.Close
    LogAudit conn, "deal", newId, "create", Request.Form("title")
    conn.Close
    Response.Write "{""ok"":true,""id"":" & newId & "}"
End Sub

Sub UpdateDeal()
    RequireAuth
    RequireCSRF
    Dim id, conn, contactId, companyId
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    contactId = NVInt(Request.Form("contact_id"))
    companyId = NVInt(Request.Form("company_id"))
    Set conn = OpenDB()
    conn.Execute "UPDATE deals SET " & _
          "title=" & SQLEscape(Request.Form("title")) & "," & _
          "value=" & SQLEscape(Request.Form("value")) & "," & _
          "stage=" & SQLEscape(Request.Form("stage")) & "," & _
          "contact_id=" & contactId & "," & _
          "company_id=" & companyId & "," & _
          "notes=" & SQLEscape(Request.Form("notes")) & "," & _
          "updated_at=datetime('now') " & _
          "WHERE id=" & CInt(id)
    LogAudit conn, "deal", id, "update", Request.Form("title")
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

Sub DeleteDeal()
    RequireAuth
    RequireCSRF
    Dim id, conn, rsName, entityName
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Set rsName = conn.Execute("SELECT title FROM deals WHERE id=" & CInt(id))
    If Not rsName.EOF Then
        entityName = NV(rsName("title"))
    Else
        entityName = "deal #" & id
    End If
    rsName.Close
    On Error Resume Next
    conn.Execute "DELETE FROM deals WHERE id=" & CInt(id)
    If Err.Number <> 0 Then
        Response.Write "{""error"":""" & JS(Err.Description) & """,""code"":500}"
        Err.Clear
        On Error GoTo 0
        Exit Sub
    End If
    On Error GoTo 0
    LogAudit conn, "deal", id, "delete", entityName
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

Sub GetDashboard()
    RequireAuth
    Dim conn, rs
    Set conn = OpenDB()
    Set rs = conn.Execute("SELECT COUNT(*) AS cnt FROM contacts")
    Dim contactCount
    contactCount = rs("cnt")
    rs.Close
    Set rs = conn.Execute("SELECT COUNT(*) AS cnt FROM deals")
    Dim dealCount
    dealCount = rs("cnt")
    rs.Close
    Set rs = conn.Execute("SELECT COALESCE(SUM(value),0) AS total FROM deals")
    Dim dealTotal
    dealTotal = rs("total")
    rs.Close
    Set rs = conn.Execute("SELECT COUNT(*) AS cnt FROM deals WHERE stage='Won'")
    Dim wonCount
    wonCount = rs("cnt")
    rs.Close
    Set rs = conn.Execute("SELECT COUNT(*) AS cnt FROM deals WHERE stage='Lost'")
    Dim lostCount
    lostCount = rs("cnt")
    rs.Close
    Set rs = conn.Execute("SELECT COUNT(*) AS cnt FROM companies")
    Dim companyCount
    companyCount = rs("cnt")
    rs.Close
    Dim dealTotalInt
    dealTotalInt = CLng(dealTotal)

    Dim pipelineItems(), pi, pipelineRow
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT stage, COUNT(*) AS cnt, COALESCE(SUM(value),0) AS total_value FROM deals GROUP BY stage ORDER BY stage", conn, adOpenForwardOnly, adLockReadOnly
    pi = 0
    Do While Not rs.EOF
        ReDim Preserve pipelineItems(pi)
        Set pipelineRow = Server.CreateObject("Scripting.Dictionary")
        pipelineRow.Add "stage", NV(rs("stage"))
        pipelineRow.Add "count", rs("cnt")
        pipelineRow.Add "total_value", CLng(rs("total_value"))
        Set pipelineItems(pi) = pipelineRow
        pi = pi + 1
        rs.MoveNext
    Loop
    rs.Close

    Dim recentItems(), ri, recentRow, hasDeal, rc, rContactId, rCompanyId, rsC, rsCo
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT * FROM (" & _
          "SELECT a.id, a.user_id, a.activity_type AS label, a.subject AS details_text, a.description, a.created_at, a.contact_id, a.deal_id, " & _
          "c.first_name, c.last_name, c.company_id, co.name AS company_name, " & _
          "d.title AS deal_title, d.contact_id AS deal_contact_id, d.company_id AS deal_company_id, " & _
          "dc.first_name AS dc_first, dc.last_name AS dc_last, dco.name AS dco_name, u.display_name " & _
          "FROM activities a " & _
          "LEFT JOIN users u ON a.user_id = u.id " & _
          "LEFT JOIN contacts c ON a.contact_id = c.id " & _
          "LEFT JOIN companies co ON c.company_id = co.id " & _
          "LEFT JOIN deals d ON a.deal_id = d.id " & _
          "LEFT JOIN contacts dc ON d.contact_id = dc.id " & _
          "LEFT JOIN companies dco ON d.company_id = dco.id " & _
          "UNION ALL " & _
          "SELECT al.id, al.user_id, al.entity_type || ' ' || al.action AS label, al.details AS details_text, NULL AS description, al.created_at, " & _
          "CASE WHEN al.entity_type='contact' THEN al.entity_id ELSE NULL END AS contact_id, " & _
          "CASE WHEN al.entity_type='deal' THEN al.entity_id ELSE NULL END AS deal_id, " & _
          "CASE WHEN al.entity_type='contact' THEN ct.first_name ELSE NULL END, " & _
          "CASE WHEN al.entity_type='contact' THEN ct.last_name ELSE NULL END, " & _
          "CASE WHEN al.entity_type='company' THEN al.entity_id ELSE NULL END AS company_id, " & _
          "CASE WHEN al.entity_type='company' THEN co2.name ELSE NULL END AS company_name, " & _
          "CASE WHEN al.entity_type='deal' THEN dl.title ELSE NULL END AS deal_title, " & _
          "CASE WHEN al.entity_type='deal' THEN dl.contact_id ELSE NULL END AS deal_contact_id, " & _
          "CASE WHEN al.entity_type='deal' THEN dl.company_id ELSE NULL END AS deal_company_id, " & _
          "CASE WHEN al.entity_type='deal' THEN ct2.first_name ELSE NULL END AS dc_first, " & _
          "CASE WHEN al.entity_type='deal' THEN ct2.last_name ELSE NULL END AS dc_last, " & _
          "CASE WHEN al.entity_type='deal' THEN co3.name ELSE NULL END AS dco_name, u2.display_name " & _
          "FROM audit_log al " & _
          "LEFT JOIN users u2 ON al.user_id = u2.id " & _
          "LEFT JOIN contacts ct ON al.entity_type='contact' AND al.entity_id=ct.id " & _
          "LEFT JOIN companies co2 ON al.entity_type='company' AND al.entity_id=co2.id " & _
          "LEFT JOIN deals dl ON al.entity_type='deal' AND al.entity_id=dl.id " & _
          "LEFT JOIN contacts ct2 ON al.entity_type='deal' AND dl.contact_id=ct2.id " & _
          "LEFT JOIN companies co3 ON al.entity_type='deal' AND dl.company_id=co3.id" & _
          ") ORDER BY created_at DESC LIMIT 10", conn, adOpenForwardOnly, adLockReadOnly
    ri = 0
    Do While Not rs.EOF
        ReDim Preserve recentItems(ri)
        Set recentRow = Server.CreateObject("Scripting.Dictionary")
        recentRow.Add "id", rs("id")
        recentRow.Add "deal_id", NVIntObj(rs("deal_id"))
        recentRow.Add "user_id", NVIntObj(rs("user_id"))
        recentRow.Add "activity_type", NV(rs("label"))
        recentRow.Add "subject", NV(rs("details_text"))
        recentRow.Add "description", NV(rs("description"))
        recentRow.Add "display_name", NV(rs("display_name"))
        recentRow.Add "created_at", NV(rs("created_at"))
        recentRow.Add "deal_title", NV(rs("deal_title"))

        hasDeal = (Not IsNull(rs("deal_id")))
        If hasDeal Then
            recentRow.Add "contact_id", NVIntObj(rs("deal_contact_id"))
            recentRow.Add "company_id", NVIntObj(rs("deal_company_id"))
            recentRow.Add "contact_name", NV(rs("dc_first")) & " " & NV(rs("dc_last"))
            recentRow.Add "company_name", NV(rs("dco_name"))
        Else
            recentRow.Add "contact_id", NVIntObj(rs("contact_id"))
            recentRow.Add "company_id", NVIntObj(rs("company_id"))
            recentRow.Add "contact_name", NV(rs("first_name")) & " " & NV(rs("last_name"))
            recentRow.Add "company_name", NV(rs("company_name"))
        End If
        Set recentItems(ri) = recentRow
        ri = ri + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close

    Dim pipelineJson, recentJson
    If pi = 0 Then
        pipelineJson = "[]"
    Else
        pipelineJson = ASPPY.json.Encode(pipelineItems)
    End If
    If ri = 0 Then
        recentJson = "[]"
    Else
        recentJson = ASPPY.json.Encode(recentItems)
    End If
    Response.Write "{""contacts"":" & contactCount & ",""deals"":" & dealCount & ",""total_value"":" & dealTotalInt & ",""won"":" & wonCount & ",""lost"":" & lostCount & ",""companies"":" & companyCount & ",""pipeline"":" & pipelineJson & ",""recent_activities"":" & recentJson & "}"
End Sub

' --- ACTIVITIES ---

Sub ListActivities()
    RequireAuth
    Dim conn, rs, sql, items(), i, row, contactId, dealId
    contactId = Request.QueryString("contact_id")
    dealId = Request.QueryString("deal_id")
    Set conn = OpenDB()
    sql = "SELECT a.id, a.contact_id, a.deal_id, a.user_id, a.activity_type, a.subject, a.description, a.created_at, u.display_name " & _
          "FROM activities a LEFT JOIN users u ON a.user_id = u.id WHERE 1=1"
    If contactId <> "" Then sql = sql & " AND a.contact_id=" & CInt(contactId)
    If dealId <> "" Then sql = sql & " AND a.deal_id=" & CInt(dealId)
    sql = sql & " ORDER BY a.created_at DESC"
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "contact_id", NVIntObj(rs("contact_id"))
        row.Add "deal_id", NVIntObj(rs("deal_id"))
        row.Add "user_id", NVIntObj(rs("user_id"))
        row.Add "activity_type", NV(rs("activity_type"))
        row.Add "subject", NV(rs("subject"))
        row.Add "description", NV(rs("description"))
        row.Add "display_name", NV(rs("display_name"))
        row.Add "created_at", NV(rs("created_at"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

Sub AddActivity()
    RequireAuth
    RequireCSRF
    Dim conn, sql, contactId, dealId
    Set conn = OpenDB()
    contactId = NVInt(Request.Form("contact_id"))
    dealId = NVInt(Request.Form("deal_id"))
    sql = "INSERT INTO activities (contact_id, deal_id, user_id, activity_type, subject, description) VALUES (" & _
          contactId & "," & _
          dealId & "," & _
          CInt(Session("user_id")) & "," & _
          SQLEscape(Request.Form("activity_type")) & "," & _
          SQLEscape(Request.Form("subject")) & "," & _
          SQLEscape(Request.Form("description")) & ")"
    conn.Execute sql
    Dim rs
    Set rs = conn.Execute("SELECT last_insert_rowid() AS newid")
    Dim newId
    newId = rs("newid")
    rs.Close
    conn.Close
    Response.Write "{""ok"":true,""id"":" & newId & "}"
End Sub

Sub DeleteActivity()
    RequireAuth
    RequireCSRF
    Dim id, conn
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    conn.Execute "DELETE FROM activities WHERE id=" & CInt(id)
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

' --- EMAILS ---

Sub ListEmails()
    RequireAuth
    Dim conn, rs, sql, items(), i, row, contactId, dealId
    contactId = Request.QueryString("contact_id")
    dealId = Request.QueryString("deal_id")
    Set conn = OpenDB()
    sql = "SELECT e.id, e.contact_id, e.deal_id, e.user_id, e.subject, e.body, e.direction, e.created_at, u.display_name " & _
          "FROM emails e LEFT JOIN users u ON e.user_id = u.id WHERE 1=1"
    If contactId <> "" Then sql = sql & " AND e.contact_id=" & CInt(contactId)
    If dealId <> "" Then sql = sql & " AND e.deal_id=" & CInt(dealId)
    sql = sql & " ORDER BY e.created_at DESC"
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "contact_id", NVIntObj(rs("contact_id"))
        row.Add "deal_id", NVIntObj(rs("deal_id"))
        row.Add "user_id", NVIntObj(rs("user_id"))
        row.Add "subject", NV(rs("subject"))
        row.Add "body", NV(rs("body"))
        row.Add "direction", NV(rs("direction"))
        row.Add "display_name", NV(rs("display_name"))
        row.Add "created_at", NV(rs("created_at"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

Sub AddEmail()
    RequireAuth
    RequireCSRF
    Dim conn, sql, contactId, dealId
    Set conn = OpenDB()
    contactId = NVInt(Request.Form("contact_id"))
    dealId = NVInt(Request.Form("deal_id"))
    sql = "INSERT INTO emails (contact_id, deal_id, user_id, subject, body, direction) VALUES (" & _
          contactId & "," & _
          dealId & "," & _
          CInt(Session("user_id")) & "," & _
          SQLEscape(Request.Form("subject")) & "," & _
          SQLEscape(Request.Form("body")) & "," & _
          SQLEscape(Request.Form("direction")) & ")"
    conn.Execute sql
    Dim rs
    Set rs = conn.Execute("SELECT last_insert_rowid() AS newid")
    Dim newId
    newId = rs("newid")
    rs.Close
    conn.Close
    Response.Write "{""ok"":true,""id"":" & newId & "}"
End Sub

Sub DeleteEmail()
    RequireAuth
    RequireCSRF
    Dim id, conn
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    conn.Execute "DELETE FROM emails WHERE id=" & CInt(id)
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

' --- TASKS ---

Sub ListTasks()
    RequireAuth
    Dim conn, rs, sql, items(), i, row, contactId, dealId, userId
    contactId = Request.QueryString("contact_id")
    dealId = Request.QueryString("deal_id")
    userId = Request.QueryString("user_id")
    Set conn = OpenDB()
    sql = "SELECT t.id, t.contact_id, t.deal_id, t.user_id, t.title, t.due_date, t.completed, t.created_at, " & _
          "c.first_name || ' ' || c.last_name AS contact_name, " & _
          "u.display_name AS assigned_to " & _
          "FROM tasks t LEFT JOIN contacts c ON t.contact_id = c.id LEFT JOIN users u ON t.user_id = u.id"
    If IsAdmin() Then
        sql = sql & " WHERE 1=1"
    Else
        sql = sql & " WHERE t.user_id=" & CInt(Session("user_id"))
    End If
    If contactId <> "" Then sql = sql & " AND t.contact_id=" & CInt(contactId)
    If dealId <> "" Then sql = sql & " AND t.deal_id=" & CInt(dealId)
    If userId <> "" Then sql = sql & " AND t.user_id=" & CInt(userId)
    sql = sql & " ORDER BY t.due_date ASC"
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "contact_id", NVIntObj(rs("contact_id"))
        row.Add "deal_id", NVIntObj(rs("deal_id"))
        row.Add "user_id", NVIntObj(rs("user_id"))
        row.Add "title", NV(rs("title"))
        row.Add "due_date", NV(rs("due_date"))
        row.Add "completed", rs("completed")
        row.Add "contact_name", NV(rs("contact_name"))
        row.Add "assigned_to", NV(rs("assigned_to"))
        row.Add "created_at", NV(rs("created_at"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

Sub AddTask()
    RequireAuth
    RequireCSRF
    Dim conn, sql, contactId, dealId, userId
    Set conn = OpenDB()
    contactId = NVInt(Request.Form("contact_id"))
    dealId = NVInt(Request.Form("deal_id"))
    userId = NVInt(Request.Form("user_id"))
    If userId = "null" Or userId = "" Then userId = CInt(Session("user_id"))
    sql = "INSERT INTO tasks (contact_id, deal_id, user_id, title, due_date) VALUES (" & _
          contactId & "," & _
          dealId & "," & _
          userId & "," & _
          SQLEscape(Request.Form("title")) & "," & _
          SQLEscape(Request.Form("due_date")) & ")"
    conn.Execute sql
    Dim rs
    Set rs = conn.Execute("SELECT last_insert_rowid() AS newid")
    Dim newId
    newId = rs("newid")
    rs.Close
    conn.Close
    Response.Write "{""ok"":true,""id"":" & newId & "}"
End Sub

Sub UpdateTask()
    RequireAuth
    RequireCSRF
    Dim id, conn, contactId, userId
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Dim title, dueDate, completed
    title = Request.Form("title")
    dueDate = Request.Form("due_date")
    contactId = NVInt(Request.Form("contact_id"))
    userId = NVInt(Request.Form("user_id"))
    completed = Request.Form("completed")
    Dim sql
    If title <> "" Then
        sql = "UPDATE tasks SET title=" & SQLEscape(title) & ",due_date=" & SQLEscape(dueDate) & ",contact_id=" & contactId & ",user_id=" & userId & ",completed=" & CInt(completed) & " WHERE id=" & CInt(id)
    Else
        sql = "UPDATE tasks SET completed=" & CInt(completed) & " WHERE id=" & CInt(id)
    End If
    conn.Execute sql
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

Sub DeleteTask()
    RequireAuth
    RequireCSRF
    Dim id, conn
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    conn.Execute "DELETE FROM tasks WHERE id=" & CInt(id)
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

' --- AUDIT LOG ---

Sub ListAudit()
    RequireAdmin
    Dim conn, rs, sql, items(), i, row
    Set conn = OpenDB()
    sql = "SELECT a.id, a.user_id, a.entity_type, a.entity_id, a.action, a.details, a.created_at, u.display_name " & _
          "FROM audit_log a LEFT JOIN users u ON a.user_id = u.id ORDER BY a.created_at DESC"
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "user_id", NVIntObj(rs("user_id"))
        row.Add "entity_type", NV(rs("entity_type"))
        row.Add "entity_id", NVIntObj(rs("entity_id"))
        row.Add "action", NV(rs("action"))
        row.Add "details", NV(rs("details"))
        row.Add "display_name", NV(rs("display_name"))
        row.Add "created_at", NV(rs("created_at"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

' --- GLOBAL SEARCH ---

Sub DoSearch()
    RequireAuth
    Dim conn, rs, q, items(), i, row, likeQ
    q = Request.QueryString("q")
    If q = "" Then
        Response.Write "[]"
        Exit Sub
    End If
    likeQ = "%" & Replace(q, "'", "''") & "%"
    Set conn = OpenDB()
    i = 0

    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT id, first_name, last_name, email FROM contacts WHERE first_name LIKE " & SQLEscape(likeQ) & " OR last_name LIKE " & SQLEscape(likeQ) & " OR email LIKE " & SQLEscape(likeQ), conn, adOpenForwardOnly, adLockReadOnly
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "type", "contact"
        row.Add "id", rs("id")
        row.Add "name", NV(rs("first_name")) & " " & NV(rs("last_name"))
        row.Add "email", NV(rs("email"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close

    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT id, name, email FROM companies WHERE name LIKE " & SQLEscape(likeQ) & " OR email LIKE " & SQLEscape(likeQ), conn, adOpenForwardOnly, adLockReadOnly
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "type", "company"
        row.Add "id", rs("id")
        row.Add "name", NV(rs("name"))
        row.Add "email", NV(rs("email"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close

    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open "SELECT id, title FROM deals WHERE title LIKE " & SQLEscape(likeQ), conn, adOpenForwardOnly, adLockReadOnly
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "type", "deal"
        row.Add "id", rs("id")
        row.Add "name", NV(rs("title"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close

    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

' --- DUPLICATE DETECTION ---

Sub CheckDuplicates()
    RequireAuth
    RequireCSRF
    Dim conn, rs, sql, items(), i, row, email, phone
    email = Request.Form("email")
    phone = Request.Form("phone")
    Set conn = OpenDB()
    sql = "SELECT id, first_name, last_name, email, phone FROM contacts WHERE 1=0"
    If email <> "" Then sql = sql & " OR email=" & SQLEscape(email)
    If phone <> "" Then sql = sql & " OR phone=" & SQLEscape(phone)
    Set rs = Server.CreateObject("ADODB.Recordset")
    rs.Open sql, conn, adOpenForwardOnly, adLockReadOnly
    i = 0
    Do While Not rs.EOF
        ReDim Preserve items(i)
        Set row = Server.CreateObject("Scripting.Dictionary")
        row.Add "id", rs("id")
        row.Add "first_name", NV(rs("first_name"))
        row.Add "last_name", NV(rs("last_name"))
        row.Add "email", NV(rs("email"))
        row.Add "phone", NV(rs("phone"))
        Set items(i) = row
        i = i + 1
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    If i = 0 Then
        Response.Write "[]"
    Else
        Response.Write ASPPY.json.Encode(items)
    End If
End Sub

' --- SETTINGS / EMAIL ---

Sub GetSettings()
    RequireAdmin
    Dim conn, rs, result, first
    Set conn = OpenDB()
    Set rs = conn.Execute("SELECT key, value FROM settings ORDER BY key")
    result = "{"
    first = True
    Do While Not rs.EOF
        If Not first Then result = result & ","
        first = False
        result = result & """" & JS(CStr(rs("key"))) & """:""" & JS(NV(rs("value"))) & """"
        rs.MoveNext
    Loop
    rs.Close
    conn.Close
    result = result & "}"
    Response.Write result
End Sub

Sub SaveSettings()
    RequireAdmin
    RequireCSRF
    Dim conn, keys, i, val
    keys = Array("smtp_server", "smtp_port", "smtp_user", "smtp_pass", "smtp_use_ssl", "smtp_from_email", "smtp_from_name", "email_template_password_reset_subject", "email_template_password_reset_body")
    Set conn = OpenDB()
    For i = 0 To UBound(keys)
        val = Request.Form(keys(i))
        conn.Execute "DELETE FROM settings WHERE key=" & SQLEscape(keys(i))
        If val <> "" Then
            conn.Execute "INSERT INTO settings (key, value) VALUES (" & SQLEscape(keys(i)) & "," & SQLEscape(val) & ")"
        End If
    Next
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

Sub ResetPassword()
    RequireAdmin
    RequireCSRF
    Dim id, conn, rs, newPw, hashedPw, hasher, userEmail, userName, userDisplayName
    id = Request.Form("id")
    If id = "" Then
        Response.Write "{""error"":""id required"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Set rs = conn.Execute("SELECT id, username, display_name, email FROM users WHERE id=" & CInt(id))
    If rs.EOF Then
        rs.Close
        conn.Close
        Response.Write "{""error"":""user not found"",""code"":404}"
        Exit Sub
    End If
    userName = CStr(rs("username"))
    userDisplayName = CStr(rs("display_name"))
    userEmail = NV(rs("email"))
    rs.Close
    newPw = GenerateRandomPassword()
    Set hasher = ASPPY.crypto
    hashedPw = hasher.Hash(newPw)
    conn.Execute "UPDATE users SET password=" & SQLEscape(hashedPw) & " WHERE id=" & CInt(id)
    conn.Close
    Dim emailSent
    emailSent = False
    If userEmail <> "" Then
        Dim tplSubject, tplBody
        tplSubject = GetSettingVal("email_template_password_reset_subject", "Your new password")
        tplBody = GetSettingVal("email_template_password_reset_body", "Hello {{display_name}}," & vbCrLf & vbCrLf & "Your password has been reset." & vbCrLf & vbCrLf & "Username: {{username}}" & vbCrLf & "Password: {{password}}" & vbCrLf & vbCrLf & "Please change your password after logging in.")
        tplSubject = Replace(tplSubject, "{{username}}", userName)
        tplSubject = Replace(tplSubject, "{{password}}", newPw)
        tplSubject = Replace(tplSubject, "{{display_name}}", userDisplayName)
        tplBody = Replace(tplBody, "{{username}}", userName)
        tplBody = Replace(tplBody, "{{password}}", newPw)
        tplBody = Replace(tplBody, "{{display_name}}", userDisplayName)
        emailSent = TrySendEmail(userEmail, tplSubject, tplBody)
    End If
    If emailSent Then
        Response.Write "{""ok"":true}"
    ElseIf userEmail = "" Then
        Response.Write "{""ok"":true,""warning"":""No email address on file for this user. Please share the new password securely.""}"
    Else
        Response.Write "{""ok"":true,""warning"":""Email could not be sent. Please share the new password securely.""}"
    End If
End Sub

Sub ForgotPassword()
    Dim username, conn, rs, newPw, hashedPw, hasher, userEmail, userName, userDisplayName, userId, clientIP, fpAttempts, fpStored, tplSubject, tplBody, emailSent
    clientIP = GetClientIP()
    fpAttempts = 0
    If Not IsEmpty(Application("fp_" & clientIP)) Then
        fpStored = Application("fp_" & clientIP)
        If IsArray(fpStored) Then
            If Timer - fpStored(1) < 900 Then
                fpAttempts = fpStored(0)
            Else
                Application.Lock
                Application("fp_" & clientIP) = Array(0, Timer)
                Application.UnLock
                fpAttempts = 0
            End If
        End If
    End If
    If fpAttempts >= 3 Then
        Response.Write "{""error"":""too many attempts, try again in 15 minutes"",""code"":429}"
        Exit Sub
    End If
    username = Request.Form("username")
    If username = "" Then
        Response.Write "{""message"":""If your account exists, a new password has been sent to your email.""}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Set rs = conn.Execute("SELECT id, username, display_name, email FROM users WHERE username=" & SQLEscape(username))
    If rs.EOF Then
        rs.Close
        conn.Close
        Application.Lock
        Application("fp_" & clientIP) = Array(fpAttempts + 1, Timer)
        Application.UnLock
        Response.Write "{""message"":""If your account exists, a new password has been sent to your email.""}"
        Exit Sub
    End If
    userId = rs("id")
    userName = CStr(rs("username"))
    userDisplayName = CStr(rs("display_name"))
    userEmail = NV(rs("email"))
    rs.Close
    If userEmail = "" Then
        conn.Close
        Application.Lock
        Application("fp_" & clientIP) = Array(fpAttempts + 1, Timer)
        Application.UnLock
        Response.Write "{""error"":""No email address configured for this account. Please contact your administrator.""}"
        Exit Sub
    End If
    newPw = GenerateRandomPassword()
    Set hasher = ASPPY.crypto
    hashedPw = hasher.Hash(newPw)
    conn.Execute "UPDATE users SET password=" & SQLEscape(hashedPw) & " WHERE id=" & CInt(userId)
    conn.Close
    Application.Lock
    Application("fp_" & clientIP) = Array(0, Timer)
    Application.UnLock
    tplSubject = GetSettingVal("email_template_password_reset_subject", "Your new password")
    tplBody = GetSettingVal("email_template_password_reset_body", "Hello {{display_name}}," & vbCrLf & vbCrLf & "Your password has been reset." & vbCrLf & vbCrLf & "Username: {{username}}" & vbCrLf & "Password: {{password}}" & vbCrLf & vbCrLf & "Please change your password after logging in.")
    tplSubject = Replace(tplSubject, "{{username}}", userName)
    tplSubject = Replace(tplSubject, "{{password}}", newPw)
    tplSubject = Replace(tplSubject, "{{display_name}}", userDisplayName)
    tplBody = Replace(tplBody, "{{username}}", userName)
    tplBody = Replace(tplBody, "{{password}}", newPw)
    tplBody = Replace(tplBody, "{{display_name}}", userDisplayName)
    emailSent = TrySendEmail(userEmail, tplSubject, tplBody)
    If emailSent Then
        Response.Write "{""message"":""A new password has been sent to your email address.""}"
    Else
        Response.Write "{""error"":""Could not send email. Please contact your administrator.""}"
    End If
End Sub

Sub ChangePassword()
    RequireAuth
    RequireCSRF
    Dim currentPw, newPw, conn, rs, storedHash, hasher, hashedPw
    currentPw = Request.Form("current_password")
    newPw = Request.Form("new_password")
    If currentPw = "" Or newPw = "" Then
        Response.Write "{""error"":""Both current and new password are required"",""code"":400}"
        Exit Sub
    End If
    If Len(newPw) < 4 Then
        Response.Write "{""error"":""New password must be at least 4 characters"",""code"":400}"
        Exit Sub
    End If
    Set conn = OpenDB()
    Set rs = conn.Execute("SELECT password FROM users WHERE id=" & CInt(Session("user_id")))
    If rs.EOF Then
        rs.Close
        conn.Close
        Response.Write "{""error"":""user not found"",""code"":404}"
        Exit Sub
    End If
    storedHash = CStr(rs("password"))
    rs.Close
    Set hasher = ASPPY.crypto
    If Not hasher.Verify(currentPw, storedHash) Then
        conn.Close
        Response.Write "{""error"":""current password is incorrect"",""code"":400}"
        Exit Sub
    End If
    hashedPw = hasher.Hash(newPw)
    conn.Execute "UPDATE users SET password=" & SQLEscape(hashedPw) & " WHERE id=" & CInt(Session("user_id"))
    conn.Close
    Response.Write "{""ok"":true}"
End Sub

' ============================================================
' SECTION 3: REQUEST ROUTING
' ============================================================

On Error Resume Next
InitDB
On Error GoTo 0

Select Case action
    Case "login"
        DoLogin
    Case "logout"
        DoLogout
    Case "checkauth"
        DoCheckAuth
    Case "dashboard"
        GetDashboard
    Case "list_users"
        ListUsers
    Case "add_user"
        AddUser
    Case "update_user"
        UpdateUser
    Case "delete_user"
        DeleteUser
    Case "list_companies"
        ListCompanies
    Case "add_company"
        AddCompany
    Case "update_company"
        UpdateCompany
    Case "delete_company"
        DeleteCompany
    Case "list_contacts"
        ListContacts
    Case "get_contact"
        GetContact
    Case "add_contact"
        AddContact
    Case "update_contact"
        UpdateContact
    Case "delete_contact"
        DeleteContact
    Case "list_deals"
        ListDeals
    Case "add_deal"
        AddDeal
    Case "update_deal"
        UpdateDeal
    Case "delete_deal"
        DeleteDeal
    Case "list_activities"
        ListActivities
    Case "add_activity"
        AddActivity
    Case "delete_activity"
        DeleteActivity
    Case "list_emails"
        ListEmails
    Case "add_email"
        AddEmail
    Case "delete_email"
        DeleteEmail
    Case "list_tasks"
        ListTasks
    Case "add_task"
        AddTask
    Case "update_task"
        UpdateTask
    Case "delete_task"
        DeleteTask
    Case "list_audit"
        ListAudit
    Case "search"
        DoSearch
    Case "check_duplicates"
        CheckDuplicates
    Case "get_settings"
        GetSettings
    Case "save_settings"
        SaveSettings
    Case "reset_password"
        ResetPassword
    Case "forgot_password"
        ForgotPassword
    Case "change_password"
        ChangePassword
    Case Else
        Response.Write "{""error"":""unknown action"",""code"":400}"
End Select
%>