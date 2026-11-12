from __future__ import annotations

from . import compare as compare_module
from . import images as image_tools
from . import ocr as ocr_module
from . import office_to_pdf as office_tools
from . import pdf_convert
from . import pdf_edit
from . import pdf_ops
from . import pdf_security
from .tool_types import ToolHandler

HANDLERS: dict[str, ToolHandler] = {
    "merge": pdf_ops.merge,
    "split": pdf_ops.split,
    "organize": pdf_ops.organize,
    "extract-pages": pdf_ops.extract,
    "rotate": pdf_ops.rotate,
    "crop": pdf_ops.crop,
    "nup": pdf_ops.nup,
    "compare": compare_module.compare,
    "compress": pdf_ops.compress,
    "repair": pdf_ops.repair,
    "ocr": ocr_module.ocr,
    "pdf-to-word": pdf_convert.pdf_to_docx_tool,
    "pdf-to-excel": pdf_convert.pdf_to_xlsx_tool,
    "pdf-to-pptx": pdf_convert.pdf_to_pptx_tool,
    "pdf-to-jpg": pdf_convert.make_pdf_to_images("jpg"),
    "pdf-to-png": pdf_convert.make_pdf_to_images("png"),
    "pdf-to-markdown": pdf_convert.pdf_to_markdown_tool,
    "pdf-to-html": pdf_convert.pdf_to_html_tool,
    "pdf-to-text": pdf_convert.pdf_to_text_tool,
    "pdf-to-image": pdf_convert.make_pdf_to_images(),
    "word-to-pdf": office_tools.word_to_pdf_handler,
    "excel-to-pdf": office_tools.excel_to_pdf_handler,
    "ppt-to-pdf": office_tools.ppt_to_pdf_handler,
    "html-to-pdf": office_tools.html_to_pdf_handler,
    "markdown-to-pdf": office_tools.markdown_to_pdf_handler,
    "image-to-pdf": office_tools.image_to_pdf_handler,
    "edit-pdf": pdf_edit.apply_edits,
    "sign": pdf_edit.sign,
    "watermark": pdf_edit.watermark,
    "page-numbers": pdf_edit.page_numbers,
    "redact": pdf_edit.redact,
    "protect": pdf_security.protect,
    "unlock": pdf_security.unlock,
    "image-convert": image_tools.image_convert,
    "image-compress": image_tools.image_compress,
    "image-resize": image_tools.image_resize,
    "image-crop": image_tools.image_crop,
    "image-rotate": image_tools.image_rotate,
    "image-watermark": image_tools.image_watermark,
    "favicon": image_tools.favicon,
}


def handler_for(tool_id: str) -> ToolHandler | None:
    return HANDLERS.get(tool_id)


def missing_handlers() -> list[str]:
    from .catalog import TOOLS

    return [tool.id for tool in TOOLS if tool.id not in HANDLERS]
