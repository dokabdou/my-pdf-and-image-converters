from __future__ import annotations

import io
import os
import secrets
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from pypdf.constants import UserAccessPermissions

from .errors import bad_request, unprocessable
from .pdf_ops import base_name, ensure_unlocked
from .tool_types import ToolContext, ToolOutput, ToolResult

ALL_PERMISSIONS = (
    UserAccessPermissions.PRINT
    | UserAccessPermissions.MODIFY
    | UserAccessPermissions.EXTRACT
    | UserAccessPermissions.ADD_OR_MODIFY
    | UserAccessPermissions.FILL_FORM_FIELDS
    | UserAccessPermissions.EXTRACT_TEXT_AND_GRAPHICS
    | UserAccessPermissions.ASSEMBLE_DOC
    | UserAccessPermissions.PRINT_TO_REPRESENTATION
)
PRINT_PERMISSIONS = UserAccessPermissions.PRINT | UserAccessPermissions.PRINT_TO_REPRESENTATION
VIEW_PERMISSIONS = UserAccessPermissions(0)


def protect(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    user_password = str(ctx.options.get("userPassword") or "")
    owner_password = str(ctx.options.get("ownerPassword") or "") or secrets.token_urlsafe(18)
    permissions = str(ctx.options.get("permissions") or "print")
    flags = {"all": ALL_PERMISSIONS, "print": PRINT_PERMISSIONS, "view": VIEW_PERMISSIONS}.get(
        permissions, PRINT_PERMISSIONS
    )
    try:
        reader = PdfReader(record.path, strict=False)
        if reader.is_encrypted:
            raise unprocessable(
                "Ce PDF est déjà chiffré. Déverrouillez-le avant de lui appliquer un nouveau mot de passe.",
                "already_encrypted",
            )
        writer = PdfWriter()
        writer.append(reader)
        writer.add_metadata({"/Producer": "Dok-uments", "/Creator": "Dok-uments"})
        writer.encrypt(
            user_password,
            owner_password,
            permissions_flag=flags,
            algorithm="AES-256",
        )
        target = Path(ctx.work_dir) / f"{base_name(record.name)}-protege.pdf"
        with open(target, "wb") as handle:
            writer.write(handle)
    except Exception as error:
        from .errors import AppError

        if isinstance(error, AppError):
            raise
        raise unprocessable(f"Impossible de protéger ce PDF : {error}", "pdf_unreadable") from error
    return ToolResult(
        [ToolOutput(str(target), target.name)],
        summary=(
            "PDF chiffré (AES-256) avec mot de passe"
            if user_password
            else "Permissions restreintes (AES-256, sans mot de passe à l'ouverture)"
        ),
    )


def unlock(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    password = str(ctx.options.get("password") or "")
    try:
        reader = PdfReader(record.path, strict=False)
        if reader.is_encrypted and not password:
            raise bad_request(
                "Mot de passe incorrect (ou PDF non pris en charge). Vérifiez le mot de passe d'ouverture.",
                "wrong_password",
            )
        if reader.is_encrypted:
            try:
                result = reader.decrypt(password)
            except Exception as error:
                raise bad_request("Mot de passe incorrect.", "wrong_password") from error
            if not result:
                raise bad_request("Mot de passe incorrect.", "wrong_password")
        writer = PdfWriter()
        writer.append(reader)
        writer.add_metadata({"/Producer": "Dok-uments", "/Creator": "Dok-uments"})
        try:
            writer._root_object.pop("/Metadata", None)
        except Exception:
            pass
        target = Path(ctx.work_dir) / f"{base_name(record.name)}-deverrouille.pdf"
        with open(target, "wb") as handle:
            writer.write(handle)
    except Exception as error:
        from .errors import AppError

        if isinstance(error, AppError):
            raise
        raise unprocessable(f"Ce PDF n'a pas pu être ouvert : {error}", "pdf_unreadable") from error
    return ToolResult(
        [ToolOutput(str(target), target.name)],
        summary="Protection retirée",
    )


def _unused() -> None:
    # Kept for parity with the Node implementation's imports.
    del io, os
